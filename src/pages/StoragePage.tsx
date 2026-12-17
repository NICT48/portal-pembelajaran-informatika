import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Assignment, Material, Profile, Submission } from '../lib/types'
import { deleteMaterial, signedUrl } from '../lib/api'
import { supabase } from '../lib/supabase'
import { date, fmt } from '../lib/format'
import { Empty, Modal, PageHead } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'

type StorageRpcRow = {
  id: string
  bucket_id: 'materials' | 'submissions'
  file_path: string
  size_bytes: number
  mimetype: string | null
  created_at: string | null
}

type FileCategory = 'material' | 'assignment' | 'submission' | 'orphan'

type EnrichedStorageItem = StorageRpcRow & {
  category: FileCategory
  displayName: string
  contextLabel: string
  statusBadge: string
  material?: Material
  assignment?: Assignment
  submission?: Submission
}

const FREE_QUOTA_BYTES = 1024 * 1024 * 1024 // 1 GB (1.024 MB) paket gratis Supabase

function formatBytes(bytes: number) {
  if (!bytes || bytes <= 0) return '0 KB'
  if (bytes < 1024 * 1024) {
    return `${fmt(Math.max(1, Math.round(bytes / 1024)))} KB`
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`
}

function extractShortFileName(path: string) {
  const parts = path.split('/')
  const raw = parts[parts.length - 1] || path
  return raw.replace(/^\d+_/, '')
}

async function markSubmissionFileDeleted(submissionId: string, oldName: string) {
  const nextName = `${oldName} (berkas dihapus)`
  const rpcRes = await supabase.rpc('teacher_mark_submission_file_deleted', {
    p_submission_id: submissionId,
    p_new_file_name: nextName,
  })
  if (!rpcRes.error) return

  const { error: updErr } = await supabase
    .from('submissions')
    .update({
      file_path: '',
      file_name: nextName,
    })
    .eq('id', submissionId)
  if (updErr) throw updErr
}

export default function StoragePage({
  profile,
  materials,
  assignments,
  submissions,
  reload,
}: {
  profile: Profile
  materials: Material[]
  assignments: Assignment[]
  submissions: Submission[]
  reload: () => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [rawObjects, setRawObjects] = useState<StorageRpcRow[]>([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [error, setError] = useState('')
  const [search, setSearch] = useState('')
  const [categoryFilter, setCategoryFilter] = useState<'all' | FileCategory>('all')
  const [sortBy, setSortBy] = useState<'size_desc' | 'newest' | 'oldest'>('size_desc')
  const [previewModal, setPreviewModal] = useState<{
    title: string
    url: string
    isPdf: boolean
  } | null>(null)
  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmText?: string
    danger?: boolean
    onConfirm: () => void
  } | null>(null)

  const loadStorageObjects = useCallback(async () => {
    if (profile.role !== 'teacher') return
    setLoading(true)
    setError('')
    try {
      const { data, error: rpcError } = await supabase.rpc('get_teacher_storage_objects')
      if (rpcError) throw rpcError
      setRawObjects((data || []) as StorageRpcRow[])
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data Storage. Pastikan skrip SQL Storage sudah dijalankan di Supabase.'
      )
    } finally {
      setLoading(false)
    }
  }, [profile.role])

  useEffect(() => {
    loadStorageObjects()
  }, [loadStorageObjects])

  const enrichedItems = useMemo<EnrichedStorageItem[]>(() => {
    const materialByPath = new Map<string, Material>()
    for (const m of materials) {
      if (m.file_path) materialByPath.set(m.file_path, m)
    }

    const assignmentByPath = new Map<string, Assignment>()
    for (const a of assignments) {
      if (a.file_path) assignmentByPath.set(a.file_path, a)
    }

    const submissionByPath = new Map<string, Submission>()
    for (const s of submissions) {
      if (s.file_path) submissionByPath.set(s.file_path, s)
    }

    return rawObjects.map((obj) => {
      if (obj.bucket_id === 'materials') {
        const mat = materialByPath.get(obj.file_path)
        if (mat) {
          return {
            ...obj,
            category: 'material',
            displayName: mat.title,
            contextLabel: `${mat.chapter || 'Materi'} · ${mat.file_name || extractShortFileName(obj.file_path)}`,
            statusBadge: 'Materi PDF',
            material: mat,
          }
        }

        const asg = assignmentByPath.get(obj.file_path)
        if (asg) {
          return {
            ...obj,
            category: 'assignment',
            displayName: asg.title,
            contextLabel: `Lampiran Soal · ${asg.file_name || extractShortFileName(obj.file_path)}`,
            statusBadge: 'Soal Tugas',
            assignment: asg,
          }
        }
      }

      if (obj.bucket_id === 'submissions') {
        const sub = submissionByPath.get(obj.file_path)
        if (sub) {
          const studentName = sub.profiles?.full_name || 'Santri'
          const taskTitle = sub.assignments?.title || 'Tugas'
          const gradeText =
            sub.status === 'graded' ? `Sudah dinilai (${sub.score ?? '-'})` : 'Belum dinilai'
          return {
            ...obj,
            category: 'submission',
            displayName: `${studentName} — ${taskTitle}`,
            contextLabel: `${sub.file_name || extractShortFileName(obj.file_path)} · ${gradeText}`,
            statusBadge: sub.status === 'graded' ? 'Tugas Dinilai' : 'Tugas Masuk',
            submission: sub,
          }
        }
      }

      return {
        ...obj,
        category: 'orphan',
        displayName: extractShortFileName(obj.file_path),
        contextLabel: `Bucket: ${obj.bucket_id} · Tidak terhubung ke data aktif`,
        statusBadge: 'Berkas Yatim',
      }
    })
  }, [rawObjects, materials, assignments, submissions])

  const summary = useMemo(() => {
    let totalBytes = 0
    let materialBytes = 0
    let materialCount = 0
    let submissionBytes = 0
    let submissionCount = 0
    let orphanBytes = 0
    let orphanCount = 0
    let gradedSubBytes = 0
    let gradedSubCount = 0

    for (const item of enrichedItems) {
      const size = Number(item.size_bytes) || 0
      totalBytes += size
      if (item.category === 'material' || item.category === 'assignment') {
        materialBytes += size
        materialCount += 1
      } else if (item.category === 'submission') {
        submissionBytes += size
        submissionCount += 1
        if (item.submission?.status === 'graded') {
          gradedSubBytes += size
          gradedSubCount += 1
        }
      } else {
        orphanBytes += size
        orphanCount += 1
      }
    }

    const percentUsed = Math.min(100, (totalBytes / FREE_QUOTA_BYTES) * 100)

    return {
      totalBytes,
      materialBytes,
      materialCount,
      submissionBytes,
      submissionCount,
      orphanBytes,
      orphanCount,
      gradedSubBytes,
      gradedSubCount,
      percentUsed,
    }
  }, [enrichedItems])

  const filteredItems = useMemo(() => {
    const kw = search.trim().toLowerCase()
    const list = enrichedItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (kw) {
        const hay = `${item.displayName} ${item.contextLabel} ${item.file_path}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })

    return [...list].sort((a, b) => {
      if (sortBy === 'size_desc') return (Number(b.size_bytes) || 0) - (Number(a.size_bytes) || 0)
      const timeA = a.created_at ? new Date(a.created_at).getTime() : 0
      const timeB = b.created_at ? new Date(b.created_at).getTime() : 0
      return sortBy === 'newest' ? timeB - timeA : timeA - timeB
    })
  }, [enrichedItems, search, categoryFilter, sortBy])

  async function handleOpen(item: EnrichedStorageItem) {
    if (busyId) return
    setBusyId(item.id)
    try {
      const url = await signedUrl(item.bucket_id, item.file_path)
      const isPdf =
        item.mimetype === 'application/pdf' || /\.pdf$/i.test(item.file_path)
      if (isPdf) {
        setPreviewModal({ title: item.displayName, url, isPdf: true })
      } else {
        window.open(url, '_blank', 'noopener,noreferrer')
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal membuka berkas.')
    } finally {
      setBusyId(null)
    }
  }

  function handleDeleteSingle(item: EnrichedStorageItem) {
    if (busyId || bulkBusy) return

    let confirmMsg = `Hapus berkas "${item.displayName}" (${formatBytes(item.size_bytes)}) dari Storage?`
    if (item.category === 'material') {
      confirmMsg = `Hapus materi "${item.displayName}" beserta berkas PDF-nya (${formatBytes(item.size_bytes)})?`
    } else if (item.category === 'assignment') {
      confirmMsg = `Hapus lampiran soal PDF dari tugas "${item.displayName}" (${formatBytes(item.size_bytes)})? Tugas tetap ada tanpa lampiran.`
    } else if (item.category === 'submission') {
      confirmMsg = `Hapus berkas jawaban milik ${item.displayName} (${formatBytes(item.size_bytes)}) untuk menghemat Storage? Nilai dan umpan balik santri tetap tersimpan.`
    }

    setConfirmState({
      title: 'Hapus Berkas Storage',
      message: confirmMsg,
      confirmText: 'Hapus Berkas',
      danger: true,
      onConfirm: async () => {
        setConfirmState(null)
        setBusyId(item.id)
        try {
          if (item.category === 'material' && item.material) {
            await deleteMaterial(item.material)
            reload()
          } else if (item.category === 'assignment' && item.assignment) {
            const { error: rmErr } = await supabase.storage
              .from('materials')
              .remove([item.file_path])
            if (rmErr) throw rmErr

            const { error: updErr } = await supabase
              .from('assignments')
              .update({ file_path: null, file_name: null, file_size: null })
              .eq('id', item.assignment.id)
            if (updErr) throw updErr
            reload()
          } else if (item.category === 'submission' && item.submission) {
            const { error: rmErr } = await supabase.storage
              .from('submissions')
              .remove([item.file_path])
            if (rmErr) throw rmErr

            const oldName = item.submission.file_name || extractShortFileName(item.file_path)
            await markSubmissionFileDeleted(item.submission.id, oldName)
            reload()
          } else {
            const { error: rmErr } = await supabase.storage
              .from(item.bucket_id)
              .remove([item.file_path])
            if (rmErr) throw rmErr
          }

          toastSuccess('Berkas berhasil dihapus dari Storage.')
          await loadStorageObjects()
        } catch (err) {
          toastError(err instanceof Error ? err.message : 'Gagal menghapus berkas dari Storage.')
        } finally {
          setBusyId(null)
        }
      },
    })
  }

  function handleCleanOrphans() {
    const orphans = enrichedItems.filter((i) => i.category === 'orphan')
    if (orphans.length === 0 || bulkBusy) return

    setConfirmState({
      title: 'Bersihkan Berkas Yatim',
      message: `Hapus permanen ${orphans.length} berkas yatim (${formatBytes(summary.orphanBytes)}) yang sudah tidak terhubung ke materi, tugas, maupun pengumpulan?`,
      confirmText: 'Bersihkan Sekarang',
      danger: true,
      onConfirm: async () => {
        setConfirmState(null)
        setBulkBusy(true)
        try {
          const matPaths = orphans.filter((o) => o.bucket_id === 'materials').map((o) => o.file_path)
          const subPaths = orphans.filter((o) => o.bucket_id === 'submissions').map((o) => o.file_path)

          if (matPaths.length > 0) {
            const { error: e1 } = await supabase.storage.from('materials').remove(matPaths)
            if (e1) throw e1
          }
          if (subPaths.length > 0) {
            const { error: e2 } = await supabase.storage.from('submissions').remove(subPaths)
            if (e2) throw e2
          }

          toastSuccess(`${orphans.length} berkas yatim berhasil dibersihkan.`)
          await loadStorageObjects()
        } catch (err) {
          toastError(err instanceof Error ? err.message : 'Gagal membersihkan berkas yatim.')
        } finally {
          setBulkBusy(false)
        }
      },
    })
  }

  function handleCleanGradedSubmissions() {
    const graded = enrichedItems.filter(
      (i) => i.category === 'submission' && i.submission?.status === 'graded'
    )
    if (graded.length === 0 || bulkBusy) return

    setConfirmState({
      title: 'Hapus Berkas Tugas Sudah Dinilai',
      message: `Hapus ${graded.length} berkas tugas santri yang SUDAH DINILAI (${formatBytes(summary.gradedSubBytes)}) untuk mengosongkan Storage?\n\nCatatan: Nilai dan umpan balik santri tetap aman di database.`,
      confirmText: 'Hapus Berkas',
      danger: true,
      onConfirm: async () => {
        setConfirmState(null)
        setBulkBusy(true)
        try {
          const paths = graded.map((g) => g.file_path)
          const { error: rmErr } = await supabase.storage.from('submissions').remove(paths)
          if (rmErr) throw rmErr

          for (const item of graded) {
            if (!item.submission) continue
            const oldName = item.submission.file_name || extractShortFileName(item.file_path)
            await markSubmissionFileDeleted(item.submission.id, oldName)
          }

          toastSuccess(`${graded.length} berkas tugas yang sudah dinilai berhasil dibersihkan.`)
          reload()
          await loadStorageObjects()
        } catch (err) {
          toastError(
            err instanceof Error ? err.message : 'Gagal membersihkan berkas tugas yang sudah dinilai.'
          )
        } finally {
          setBulkBusy(false)
        }
      },
    })
  }

  const barColor =
    summary.percentUsed >= 90
      ? '#dc2626'
      : summary.percentUsed >= 70
        ? '#d97706'
        : '#059669'

  return (
    <>
      <PageHead
        title="Manajemen Storage"
        text="Pantau penggunaan kapasitas 1 GB Supabase Storage dan bersihkan berkas lama."
        action={
          <button type="button" disabled={loading || bulkBusy} onClick={loadStorageObjects}>
            {loading ? 'Memuat...' : '↻ Segarkan'}
          </button>
        }
      />

      {error && <div className="notice error">{error}</div>}

      {/* Bilah Kapasitas Kuota 1 GB */}
      <div className="storage-quota-card">
        <div
          style={{
            display: 'flex',
            justifyContent: 'space-between',
            alignItems: 'baseline',
            flexWrap: 'wrap',
            gap: '8px',
            marginBottom: '8px',
          }}
        >
          <strong style={{ fontSize: '0.98rem' }}>
            Kapasitas Storage Terpakai: {formatBytes(summary.totalBytes)} / 1.024 MB (1 GB)
          </strong>
          <span style={{ fontWeight: 700, color: barColor, fontSize: '0.92rem' }}>
            {summary.percentUsed.toFixed(1)}% terpakai · Sisa{' '}
            {formatBytes(Math.max(0, FREE_QUOTA_BYTES - summary.totalBytes))}
          </span>
        </div>

        <div className="storage-bar-track">
          <div
            style={{
              width: `${Math.max(summary.totalBytes > 0 ? 2 : 0, summary.percentUsed)}%`,
              height: '100%',
              background: barColor,
              transition: 'width 0.3s ease',
            }}
          />
        </div>

        {(summary.orphanCount > 0 || summary.gradedSubCount > 0) && (
          <div className="storage-quota-actions">
            {summary.orphanCount > 0 && (
              <button
                type="button"
                className="danger"
                disabled={bulkBusy}
                onClick={handleCleanOrphans}
              >
                {bulkBusy
                  ? 'Membersihkan...'
                  : `🧹 Bersihkan Berkas Yatim (${summary.orphanCount} file · ${formatBytes(summary.orphanBytes)})`}
              </button>
            )}

            {summary.gradedSubCount > 0 && (
              <button
                type="button"
                disabled={bulkBusy}
                onClick={handleCleanGradedSubmissions}
              >
                {bulkBusy
                  ? 'Membersihkan...'
                  : `🗑️ Hapus Berkas Tugas Sudah Dinilai (${summary.gradedSubCount} file · ${formatBytes(summary.gradedSubBytes)})`}
              </button>
            )}
          </div>
        )}
      </div>

      {/* Kartu Ringkasan per Kategori */}
      <div className="stat-grid">
        <div className="stat">
          <b>{enrichedItems.length}</b>
          <span>Total berkas</span>
        </div>
        <div className="stat">
          <b>{formatBytes(summary.materialBytes)}</b>
          <span>Materi & Soal ({summary.materialCount})</span>
        </div>
        <div className="stat">
          <b>{formatBytes(summary.submissionBytes)}</b>
          <span>Tugas Santri ({summary.submissionCount})</span>
        </div>
        <div className="stat">
          <b>{formatBytes(summary.orphanBytes)}</b>
          <span>Berkas Yatim ({summary.orphanCount})</span>
        </div>
      </div>

      {/* Filter & Urutkan */}
      <div className="filters">
        <input
          placeholder="Cari nama berkas, materi, tugas, atau santri..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select
          value={categoryFilter}
          onChange={(e) => setCategoryFilter(e.target.value as 'all' | FileCategory)}
        >
          <option value="all">Semua kategori ({enrichedItems.length})</option>
          <option value="material">Materi PDF</option>
          <option value="assignment">Lampiran Soal Tugas</option>
          <option value="submission">Kiriman Tugas Santri</option>
          <option value="orphan">Berkas Yatim (Tidak Terpakai)</option>
        </select>
        <select
          value={sortBy}
          onChange={(e) => setSortBy(e.target.value as 'size_desc' | 'newest' | 'oldest')}
        >
          <option value="size_desc">Urutkan: Ukuran Terbesar</option>
          <option value="newest">Urutkan: Terbaru</option>
          <option value="oldest">Urutkan: Terlama</option>
        </select>
      </div>

      {loading ? (
        <p>Memuat daftar berkas di Storage...</p>
      ) : filteredItems.length === 0 ? (
        <Empty text="Tidak ada berkas yang cocok dengan filter." />
      ) : (
        <div className="list">
          {filteredItems.map((item) => (
            <article className="list-item" key={item.id}>
              <div>
                <span
                  className={
                    item.category === 'orphan'
                      ? 'status pending'
                      : item.category === 'submission'
                        ? 'status graded'
                        : 'pill'
                  }
                >
                  {item.statusBadge}
                </span>
                <h3>{item.displayName}</h3>
                <p>{item.contextLabel}</p>
                <small>
                  Ukuran: <b>{formatBytes(item.size_bytes)}</b> · Diunggah:{' '}
                  {item.created_at ? date(item.created_at) : '-'}
                </small>
              </div>

              <div className="actions">
                <button
                  type="button"
                  disabled={busyId === item.id}
                  onClick={() => handleOpen(item)}
                >
                  {busyId === item.id ? 'Membuka...' : 'Buka'}
                </button>
                <button
                  type="button"
                  className="danger"
                  disabled={busyId === item.id || bulkBusy}
                  onClick={() => handleDeleteSingle(item)}
                >
                  Hapus
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {previewModal && (
        <Modal title={previewModal.title} onClose={() => setPreviewModal(null)}>
          <iframe className="pdf-viewer" src={previewModal.url} />
          <a className="primary inline" href={previewModal.url} target="_blank" rel="noopener noreferrer">
            Buka / Unduh di Tab Baru
          </a>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmText={confirmState?.confirmText}
        danger={confirmState?.danger}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </>
  )
}

