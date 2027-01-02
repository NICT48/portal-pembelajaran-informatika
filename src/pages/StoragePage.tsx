import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Assignment, Material, Profile, Submission } from '../lib/types'
import { deleteMaterial, signedUrl } from '../lib/api'
import { supabase } from '../lib/supabase'
import { date, fmt, toTimestamp } from '../lib/format'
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
type MinSizeFilter = 'all' | '1mb' | '3mb' | '5mb'
type MinAgeFilter = 'all' | '30d' | '90d' | '180d'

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
const DAY_MS = 24 * 60 * 60 * 1000
const REMOVE_BATCH_SIZE = 100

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

function buildCategoryBreakdown(items: EnrichedStorageItem[]): string {
  const counts: Record<FileCategory, number> = {
    material: 0,
    assignment: 0,
    submission: 0,
    orphan: 0,
  }
  for (const item of items) {
    counts[item.category] += 1
  }
  const parts: string[] = []
  if (counts.material > 0) parts.push(`${counts.material} Materi PDF`)
  if (counts.assignment > 0) parts.push(`${counts.assignment} Soal Tugas`)
  if (counts.submission > 0) parts.push(`${counts.submission} Tugas Santri`)
  if (counts.orphan > 0) parts.push(`${counts.orphan} Berkas Yatim`)
  return parts.join(' · ')
}

function minSizeBytes(filter: MinSizeFilter): number {
  if (filter === '1mb') return 1 * 1024 * 1024
  if (filter === '3mb') return 3 * 1024 * 1024
  if (filter === '5mb') return 5 * 1024 * 1024
  return 0
}

function minAgeMs(filter: MinAgeFilter): number {
  if (filter === '30d') return 30 * DAY_MS
  if (filter === '90d') return 90 * DAY_MS
  if (filter === '180d') return 180 * DAY_MS
  return 0
}

async function removePathsInBatches(
  bucket: 'materials' | 'submissions',
  paths: string[]
): Promise<{ ok: number; fail: number }> {
  let ok = 0
  let fail = 0
  for (let i = 0; i < paths.length; i += REMOVE_BATCH_SIZE) {
    const chunk = paths.slice(i, i + REMOVE_BATCH_SIZE)
    const { error } = await supabase.storage.from(bucket).remove(chunk)
    if (error) {
      fail += chunk.length
    } else {
      ok += chunk.length
    }
  }
  return { ok, fail }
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
  const [sizeFilter, setSizeFilter] = useState<MinSizeFilter>('all')
  const [ageFilter, setAgeFilter] = useState<MinAgeFilter>('all')
  const [sortBy, setSortBy] = useState<'size_desc' | 'newest' | 'oldest'>('size_desc')
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set())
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
      const rows = (data || []) as StorageRpcRow[]
      setRawObjects(rows)
      const validIds = new Set(rows.map((r) => r.id))
      setSelectedIds((prev) => {
        if (prev.size === 0) return prev
        const next = new Set<string>()
        for (const id of prev) {
          if (validIds.has(id)) next.add(id)
        }
        return next.size === prev.size ? prev : next
      })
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
    let materialOnlyBytes = 0
    let materialOnlyCount = 0
    let submissionBytes = 0
    let submissionCount = 0
    let orphanBytes = 0
    let orphanCount = 0
    let gradedSubBytes = 0
    let gradedSubCount = 0

    for (const item of enrichedItems) {
      const size = Number(item.size_bytes) || 0
      totalBytes += size
      if (item.category === 'material') {
        materialBytes += size
        materialCount += 1
        materialOnlyBytes += size
        materialOnlyCount += 1
      } else if (item.category === 'assignment') {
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
      materialOnlyBytes,
      materialOnlyCount,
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
    const minBytes = minSizeBytes(sizeFilter)
    const minAge = minAgeMs(ageFilter)
    const now = Date.now()

    const list = enrichedItems.filter((item) => {
      if (categoryFilter !== 'all' && item.category !== categoryFilter) return false
      if (minBytes > 0 && (Number(item.size_bytes) || 0) < minBytes) return false
      if (minAge > 0) {
        const ts = toTimestamp(item.created_at)
        if (!ts || now - ts < minAge) return false
      }
      if (kw) {
        const hay = `${item.displayName} ${item.contextLabel} ${item.file_path}`.toLowerCase()
        if (!hay.includes(kw)) return false
      }
      return true
    })

    if (sortBy === 'size_desc') {
      return [...list].sort((a, b) => (Number(b.size_bytes) || 0) - (Number(a.size_bytes) || 0))
    }
    return list
      .map((item) => ({ item, ts: toTimestamp(item.created_at) }))
      .sort((a, b) => (sortBy === 'newest' ? b.ts - a.ts : a.ts - b.ts))
      .map((entry) => entry.item)
  }, [enrichedItems, search, categoryFilter, sizeFilter, ageFilter, sortBy])

  const selectedItems = useMemo(
    () => enrichedItems.filter((item) => selectedIds.has(item.id)),
    [enrichedItems, selectedIds]
  )

  const selectedTotalBytes = useMemo(
    () => selectedItems.reduce((sum, item) => sum + (Number(item.size_bytes) || 0), 0),
    [selectedItems]
  )

  const allVisibleSelected =
    filteredItems.length > 0 && filteredItems.every((item) => selectedIds.has(item.id))

  function toggleSelectItem(id: string) {
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (next.has(id)) next.delete(id)
      else next.add(id)
      return next
    })
  }

  function toggleSelectAllVisible() {
    if (filteredItems.length === 0) return
    setSelectedIds((prev) => {
      const next = new Set(prev)
      if (allVisibleSelected) {
        for (const item of filteredItems) next.delete(item.id)
      } else {
        for (const item of filteredItems) next.add(item.id)
      }
      return next
    })
  }

  function clearSelection() {
    setSelectedIds(new Set())
  }

  async function executeBulkDelete(items: EnrichedStorageItem[], label: string) {
    if (items.length === 0 || bulkBusy) return
    setBulkBusy(true)
    let successCount = 0
    let failCount = 0
    let shouldReload = false

    try {
      const matItems = items.filter((i) => i.category === 'material' && i.material)
      const asgItems = items.filter((i) => i.category === 'assignment' && i.assignment)
      const subItems = items.filter((i) => i.category === 'submission' && i.submission)
      const orphanMatPaths = items
        .filter((i) => i.category === 'orphan' && i.bucket_id === 'materials')
        .map((i) => i.file_path)
      const orphanSubPaths = items
        .filter((i) => i.category === 'orphan' && i.bucket_id === 'submissions')
        .map((i) => i.file_path)

      // 1. Materi PDF (hapus berkas + baris tabel materials)
      for (const item of matItems) {
        if (!item.material) continue
        try {
          await deleteMaterial(item.material)
          successCount += 1
          shouldReload = true
        } catch {
          failCount += 1
        }
      }

      // 2. Lampiran Soal Tugas (tugas tetap ada, hanya file_path dikosongkan)
      if (asgItems.length > 0) {
        const res = await removePathsInBatches(
          'materials',
          asgItems.map((i) => i.file_path)
        )
        failCount += res.fail
        for (const item of asgItems) {
          if (!item.assignment) continue
          try {
            const { error: updErr } = await supabase
              .from('assignments')
              .update({ file_path: null, file_name: null, file_size: null })
              .eq('id', item.assignment.id)
            if (updErr) throw updErr
            successCount += 1
            shouldReload = true
          } catch {
            failCount += 1
          }
        }
      }

      // 3. Berkas Tugas Santri (nilai & umpan balik tetap tersimpan)
      if (subItems.length > 0) {
        const res = await removePathsInBatches(
          'submissions',
          subItems.map((i) => i.file_path)
        )
        failCount += res.fail
        for (const item of subItems) {
          if (!item.submission) continue
          try {
            const oldName = item.submission.file_name || extractShortFileName(item.file_path)
            await markSubmissionFileDeleted(item.submission.id, oldName)
            successCount += 1
            shouldReload = true
          } catch {
            failCount += 1
          }
        }
      }

      // 4. Berkas Yatim
      if (orphanMatPaths.length > 0) {
        const res = await removePathsInBatches('materials', orphanMatPaths)
        successCount += res.ok
        failCount += res.fail
      }
      if (orphanSubPaths.length > 0) {
        const res = await removePathsInBatches('submissions', orphanSubPaths)
        successCount += res.ok
        failCount += res.fail
      }

      clearSelection()
      if (shouldReload) reload()
      await loadStorageObjects()

      if (failCount === 0) {
        toastSuccess(`${successCount} ${label} berhasil dihapus.`)
      } else {
        toastError(`${successCount} berhasil dihapus, ${failCount} gagal. Silakan coba segarkan dan ulangi sisanya.`)
      }
    } catch (err) {
      toastError(err instanceof Error ? err.message : `Gagal menghapus ${label}.`)
    } finally {
      setBulkBusy(false)
    }
  }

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

  function handleDeleteSelected() {
    if (selectedItems.length === 0 || bulkBusy) return
    const breakdown = buildCategoryBreakdown(selectedItems)
    const hasMaterial = selectedItems.some((i) => i.category === 'material')
    const hasSubmission = selectedItems.some((i) => i.category === 'submission')
    const extraNotes: string[] = []
    if (hasMaterial) extraNotes.push('Data Materi PDF yang dipilih akan ikut terhapus.')
    if (hasSubmission) extraNotes.push('Nilai dan umpan balik santri tetap aman di database.')

    setConfirmState({
      title: `Hapus ${selectedItems.length} Berkas Terpilih`,
      message: `Hapus permanen ${selectedItems.length} berkas (${formatBytes(selectedTotalBytes)})?\n\nRincian: ${breakdown}${extraNotes.length > 0 ? `\n\n${extraNotes.join(' ')}` : ''}`,
      confirmText: `Hapus ${selectedItems.length} Berkas`,
      danger: true,
      onConfirm: () => {
        setConfirmState(null)
        void executeBulkDelete(selectedItems, 'berkas terpilih')
      },
    })
  }

  function handleDeleteAllMaterials() {
    const matItems = enrichedItems.filter((i) => i.category === 'material' && i.material)
    if (matItems.length === 0 || bulkBusy) return

    setConfirmState({
      title: 'Hapus Semua Materi PDF',
      message: `Hapus permanen SEMUA ${matItems.length} materi PDF (${formatBytes(summary.materialOnlyBytes)}) beserta data materinya di halaman Materi?\n\nCatatan: Materi khusus video YouTube (tanpa berkas PDF), tugas, dan nilai santri tidak ikut terhapus.`,
      confirmText: 'Hapus Semua Materi PDF',
      danger: true,
      onConfirm: () => {
        setConfirmState(null)
        void executeBulkDelete(matItems, 'materi PDF')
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
      onConfirm: () => {
        setConfirmState(null)
        void executeBulkDelete(orphans, 'berkas yatim')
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
      onConfirm: () => {
        setConfirmState(null)
        void executeBulkDelete(graded, 'berkas tugas sudah dinilai')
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
        text="Pantau kapasitas 1 GB Supabase Storage, filter file besar/lama, dan hapus banyak berkas sekaligus."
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

        {(summary.materialOnlyCount > 0 || summary.orphanCount > 0 || summary.gradedSubCount > 0) && (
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

            {summary.materialOnlyCount > 0 && (
              <button
                type="button"
                className="danger"
                disabled={bulkBusy}
                onClick={handleDeleteAllMaterials}
              >
                {bulkBusy
                  ? 'Menghapus...'
                  : `🗑️ Hapus Semua Materi PDF (${summary.materialOnlyCount} file · ${formatBytes(summary.materialOnlyBytes)})`}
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
      <div className="filters storage-filters-grid">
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
          value={sizeFilter}
          aria-label="Filter ukuran minimum"
          onChange={(e) => setSizeFilter(e.target.value as MinSizeFilter)}
        >
          <option value="all">Semua ukuran</option>
          <option value="1mb">Ukuran ≥ 1 MB</option>
          <option value="3mb">Ukuran ≥ 3 MB</option>
          <option value="5mb">Ukuran ≥ 5 MB</option>
        </select>
        <select
          value={ageFilter}
          aria-label="Filter usia berkas"
          onChange={(e) => setAgeFilter(e.target.value as MinAgeFilter)}
        >
          <option value="all">Semua usia</option>
          <option value="30d">Lebih dari 30 hari</option>
          <option value="90d">Lebih dari 90 hari</option>
          <option value="180d">Lebih dari 180 hari</option>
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

      {/* Bar Pilih Semua & Aksi Hapus Massal */}
      {filteredItems.length > 0 && (
        <div className={`storage-bulk-bar ${selectedItems.length > 0 ? 'has-selection' : ''}`}>
          <label className="storage-select-all">
            <input
              type="checkbox"
              checked={allVisibleSelected}
              disabled={bulkBusy}
              onChange={toggleSelectAllVisible}
            />
            <span>
              {allVisibleSelected
                ? `Batalkan semua hasil filter (${filteredItems.length})`
                : `Pilih semua yang ditampilkan (${filteredItems.length})`}
            </span>
          </label>

          {selectedItems.length > 0 && (
            <div className="storage-bulk-actions">
              <span className="storage-bulk-summary">
                <b>{selectedItems.length} berkas dipilih</b> · {formatBytes(selectedTotalBytes)}
              </span>
              <button
                type="button"
                className="ghost"
                disabled={bulkBusy}
                onClick={clearSelection}
              >
                Batal Pilih
              </button>
              <button
                type="button"
                className="danger"
                disabled={bulkBusy}
                onClick={handleDeleteSelected}
              >
                {bulkBusy ? 'Menghapus...' : `Hapus Terpilih (${selectedItems.length})`}
              </button>
            </div>
          )}
        </div>
      )}

      {loading ? (
        <p>Memuat daftar berkas di Storage...</p>
      ) : filteredItems.length === 0 ? (
        <Empty text="Tidak ada berkas yang cocok dengan filter." />
      ) : (
        <div className="list">
          {filteredItems.map((item) => {
            const isSelected = selectedIds.has(item.id)
            return (
              <article
                className={`list-item storage-list-item ${isSelected ? 'is-selected' : ''}`}
                key={item.id}
              >
                <label className="storage-item-check" aria-label={`Pilih ${item.displayName}`}>
                  <input
                    type="checkbox"
                    checked={isSelected}
                    disabled={bulkBusy || busyId === item.id}
                    onChange={() => toggleSelectItem(item.id)}
                  />
                </label>

                <div style={{ flex: 1, minWidth: 0 }}>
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
                    disabled={busyId === item.id || bulkBusy}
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
            )
          })}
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
