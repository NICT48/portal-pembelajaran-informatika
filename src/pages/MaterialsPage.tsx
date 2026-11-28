import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import type { ClassRoom, Material, Profile } from '../lib/types'
import { createMaterial, deleteMaterial, signedUrl } from '../lib/api'
import { Empty, Field, Modal, PageHead, fmt } from '../components/UI'
import { ConfirmDialog, useToast } from '../components/Toast'
import ReadingStatusBadge from '../components/ReadingStatusBadge'
import {
  getMaterialStudentReadingDetails,
  getTeacherReadingSummary,
  type ReadingProgress,
  type ReadingStatus,
  type StudentReadingDetail,
  type TeacherReadingSummary,
} from '../lib/readingProgress'

const MaterialPdfReader = lazy(() => import('../components/MaterialPdfReader'))

function formatDateTime(iso: string | null) {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '-'
  }
}

function escapeCsvCell(value: string | number | null | undefined) {
  const str = value == null ? '' : String(value)
  if (str.includes('"') || str.includes(',') || str.includes('\r') || str.includes('\n')) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]
  const bom = String.fromCharCode(0xfeff)
  const csvContent = bom + lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

const URL_CACHE_TTL_MS = 45 * 60 * 1000

type OverlayType = 'viewer' | 'summary' | 'upload'

export default function MaterialsPage({
  profile,
  materials,
  classes,
  reload,
  readingProgress = [],
  onReadingProgressChanged = () => {},
}: {
  profile: Profile
  materials: Material[]
  classes: ClassRoom[]
  reload: () => void
  readingProgress?: ReadingProgress[]
  onReadingProgressChanged?: (item: ReadingProgress) => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [open, setOpen] = useState(false)
  const [viewer, setViewer] = useState<{ material: Material; url: string } | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Material | null>(null)

  const urlCacheRef = useRef<Map<string, { url: string; expiresAt: number }>>(new Map())
  const pendingUrlRef = useRef<Map<string, Promise<string>>>(new Map())
  const activeOverlayRef = useRef<OverlayType | null>(null)

  const pushOverlayHistory = useCallback((overlay: OverlayType) => {
    if (typeof window === 'undefined') return
    if (activeOverlayRef.current === overlay) return
    window.history.pushState(
      { ...(window.history.state || {}), portalOverlay: overlay },
      ''
    )
    activeOverlayRef.current = overlay
  }, [])

  const closeOverlay = useCallback((overlay: OverlayType) => {
    if (overlay === 'viewer') setViewer(null)
    if (overlay === 'summary') setSummaryModal(null)
    if (overlay === 'upload') setOpen(false)

    if (
      typeof window !== 'undefined' &&
      activeOverlayRef.current === overlay &&
      window.history.state?.portalOverlay === overlay
    ) {
      activeOverlayRef.current = null
      window.history.back()
    } else {
      activeOverlayRef.current = null
    }
  }, [])

  useEffect(() => {
    function handlePopState(event: PopStateEvent) {
      const currentOverlay = event.state?.portalOverlay ?? null
      if (activeOverlayRef.current && currentOverlay !== activeOverlayRef.current) {
        const closing = activeOverlayRef.current
        activeOverlayRef.current = null
        if (closing === 'viewer') setViewer(null)
        if (closing === 'summary') setSummaryModal(null)
        if (closing === 'upload') setOpen(false)
      }
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const [summaries, setSummaries] = useState<TeacherReadingSummary[]>([])
  const [summaryModal, setSummaryModal] = useState<Material | null>(null)
  const [studentDetails, setStudentDetails] = useState<StudentReadingDetail[]>([])
  const [loadingDetails, setLoadingDetails] = useState(false)
  const [detailsError, setDetailsError] = useState('')
  const [statusFilter, setStatusFilter] = useState<'all' | ReadingStatus>('all')

  const getOrFetchSignedUrl = useCallback((filePath: string): Promise<string> => {
    const cached = urlCacheRef.current.get(filePath)
    if (cached && cached.expiresAt > Date.now()) {
      return Promise.resolve(cached.url)
    }

    const inFlight = pendingUrlRef.current.get(filePath)
    if (inFlight) {
      return inFlight
    }

    const request = signedUrl('materials', filePath)
      .then((url) => {
        urlCacheRef.current.set(filePath, {
          url,
          expiresAt: Date.now() + URL_CACHE_TTL_MS,
        })
        return url
      })
      .finally(() => {
        pendingUrlRef.current.delete(filePath)
      })

    pendingUrlRef.current.set(filePath, request)
    return request
  }, [])

  useEffect(() => {
    if (profile.role !== 'student') return
    import('react-pdf')
      .then(({ pdfjs }) => {
        const workerSrc = pdfjs.GlobalWorkerOptions.workerSrc
        if (typeof workerSrc === 'string' && workerSrc) {
          fetch(workerSrc).catch(() => {})
        }
      })
      .catch(() => {})
  }, [profile.role])

  useEffect(() => {
    if (profile.role !== 'student' || materials.length === 0) return
    let cancelled = false

    async function prefetchMaterials() {
      await new Promise((resolve) => window.setTimeout(resolve, 300))
      if (cancelled) return

      const prioritized = [...materials].sort((a, b) => {
        const progA = readingProgress.find((p) => p.material_id === a.id)?.status
        const progB = readingProgress.find((p) => p.material_id === b.id)?.status
        const scoreA = progA === 'completed' ? 1 : 0
        const scoreB = progB === 'completed' ? 1 : 0
        return scoreA - scoreB
      })

      for (const m of prioritized.slice(0, 10)) {
        if (cancelled) break
        if (!m.file_path) continue

        const cached = urlCacheRef.current.get(m.file_path)
        if (cached && cached.expiresAt > Date.now()) continue

        await getOrFetchSignedUrl(m.file_path).catch(() => {})
        await new Promise((resolve) => window.setTimeout(resolve, 150))
      }
    }

    prefetchMaterials()
    return () => {
      cancelled = true
    }
  }, [profile.role, materials, readingProgress, getOrFetchSignedUrl])

  const loadSummaries = useCallback(async () => {
    if (profile.role !== 'teacher') return
    try {
      const data = await getTeacherReadingSummary()
      setSummaries(data)
    } catch {
      // Abaikan jika view belum tersedia
    }
  }, [profile.role])

  useEffect(() => {
    loadSummaries()
  }, [loadSummaries, materials])

  async function openReadingSummary(m: Material, pushHistory = true) {
    if (pushHistory) pushOverlayHistory('summary')
    setSummaryModal(m)
    setStatusFilter('all')
    setLoadingDetails(true)
    setDetailsError('')
    try {
      const rows = await getMaterialStudentReadingDetails(m.id)
      setStudentDetails(rows)
      await loadSummaries()
    } catch (err) {
      setDetailsError(err instanceof Error ? err.message : 'Gagal memuat rekap membaca santri.')
      setStudentDetails([])
    } finally {
      setLoadingDetails(false)
    }
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    try {
      const f = new FormData(e.currentTarget)
      await createMaterial({
        title: String(f.get('title')),
        chapter: String(f.get('chapter')),
        description: String(f.get('description')),
        classIds: f.getAll('classes').map(String),
        file: f.get('file') as File,
        teacherId: profile.id,
      })
      closeOverlay('upload')
      toastSuccess('Materi PDF berhasil diunggah.')
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal mengunggah materi PDF.')
    } finally {
      setBusy(false)
    }
  }

  async function view(m: Material) {
    if (!m.file_path || openingId) return

    const cached = urlCacheRef.current.get(m.file_path)
    if (cached && cached.expiresAt > Date.now()) {
      pushOverlayHistory('viewer')
      setViewer({ material: m, url: cached.url })
      return
    }

    setOpeningId(m.id)
    try {
      const url = await getOrFetchSignedUrl(m.file_path)
      pushOverlayHistory('viewer')
      setViewer({ material: m, url })
    } catch (err) {
      toastError(
        err instanceof Error ? err.message : 'Gagal membuka materi. Periksa koneksi internet Anda.'
      )
    } finally {
      setOpeningId(null)
    }
  }

  const filteredDetails =
    statusFilter === 'all'
      ? studentDetails
      : studentDetails.filter((item) => item.status === statusFilter)

  const selectedMaterialSummaries = summaryModal
    ? summaries.filter((s) => s.material_id === summaryModal.id)
    : []

  function exportReadingCsv() {
    if (!summaryModal || filteredDetails.length === 0) return

    const statusLabel = (st: ReadingStatus) => {
      if (st === 'completed') return 'Selesai Membaca'
      if (st === 'reading') return 'Sedang Membaca'
      return 'Belum Dibaca'
    }

    const headers = [
      'No',
      'Nama Santri',
      'Kelas',
      'Status Membaca',
      'Progres (%)',
      'Halaman Terakhir',
      'Total Halaman',
      'Waktu',
    ]

    const rows = filteredDetails.map((row, index) => [
      index + 1,
      row.full_name,
      row.class_name,
      statusLabel(row.status),
      Math.round(row.progress_percent),
      row.current_page || 0,
      row.total_pages ?? '-',
      row.status === 'completed'
        ? formatDateTime(row.completed_at)
        : row.status === 'reading'
          ? formatDateTime(row.last_read_at)
          : '-',
    ])

    const safeTitle = summaryModal.title.replace(/[^a-zA-Z0-9_-]+/g, '_').slice(0, 40)
    const dateStamp = new Date().toISOString().slice(0, 10)
    downloadCsvFile(`rekap-baca-${safeTitle}-${dateStamp}.csv`, headers, rows)
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Materi PDF' : 'Materi Pembelajaran'}
        text={
          profile.role === 'teacher'
            ? 'Unggah PDF dan pantau status selesai membaca santri.'
            : 'Baca materi yang ditujukan untuk kelas Anda dan pantau progres bacaan.'
        }
        action={
          profile.role === 'teacher' ? (
            <button
              className="primary"
              onClick={() => {
                pushOverlayHistory('upload')
                setOpen(true)
              }}
            >
              + Unggah PDF
            </button>
          ) : undefined
        }
      />

      {materials.length === 0 ? (
        <Empty text="Belum ada materi untuk kelas ini." />
      ) : (
        <div className="list">
          {materials.map((m) => {
            const matSummaries = summaries.filter((s) => s.material_id === m.id)
            const totalCompleted = matSummaries.reduce((sum, s) => sum + s.completed_students, 0)
            const totalReading = matSummaries.reduce((sum, s) => sum + s.reading_students, 0)
            const totalTarget = matSummaries.reduce((sum, s) => sum + s.target_students, 0)
            const isOpening = openingId === m.id

            const myProg =
              profile.role === 'student'
                ? readingProgress.find((item) => item.material_id === m.id)
                : undefined
            const pct =
              myProg?.status === 'completed'
                ? 100
                : Math.min(100, Math.max(0, Math.round(myProg?.progress_percent || 0)))

            const teacherPct =
              totalTarget > 0 ? Math.min(100, Math.round((totalCompleted / totalTarget) * 100)) : 0

            return (
              <article className="list-item" key={m.id}>
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '6px',
                      alignItems: 'center',
                      marginBottom: '6px',
                    }}
                  >
                    <span
                      style={{
                        background: '#fee2e2',
                        color: '#b91c1c',
                        padding: '3px 8px',
                        borderRadius: '8px',
                        fontWeight: 900,
                        fontSize: '11px',
                      }}
                    >
                      PDF
                    </span>
                    <span className="pill">{m.chapter || 'Materi'}</span>
                    {profile.role === 'student' && <ReadingStatusBadge progress={myProg} />}
                  </div>

                  <h3>{m.title}</h3>
                  {m.description && <p style={{ margin: '4px 0 8px' }}>{m.description}</p>}
                  <small>
                    {m.file_name} · {m.file_size ? fmt(Math.round(m.file_size / 1024)) + ' KB' : '-'}
                  </small>

                  {/* Progress Bar Visual untuk Santri */}
                  {profile.role === 'student' && (
                    <div className="card-progress-wrap" style={{ maxWidth: '460px' }}>
                      <div className="card-progress-meta">
                        <span>Progres Membaca</span>
                        <b>{pct}%</b>
                      </div>
                      <div className="card-progress-track">
                        <span
                          className={`card-progress-fill ${pct === 100 ? 'done' : ''}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Progress Bar & Ringkasan Baca untuk Guru */}
                  {profile.role === 'teacher' && (
                    <div
                      className="sub-panel"
                      style={{ marginTop: '10px', marginBottom: 0, maxWidth: '520px' }}
                    >
                      <div className="card-progress-meta">
                        <span style={{ fontWeight: 600, color: '#0f766e' }}>
                          ✓ Selesai: {totalCompleted} / {totalTarget} santri
                        </span>
                        <b>{teacherPct}%</b>
                      </div>
                      <div className="card-progress-track" style={{ margin: '6px 0' }}>
                        <span
                          className="card-progress-fill done"
                          style={{ width: `${teacherPct}%` }}
                        />
                      </div>
                      {totalReading > 0 && (
                        <div style={{ color: '#b45309', fontSize: '0.8rem' }}>
                          • {totalReading} santri sedang membaca
                        </div>
                      )}
                      {matSummaries.length > 0 && (
                        <div style={{ color: '#64748b', fontSize: '0.78rem', marginTop: '3px' }}>
                          {matSummaries
                            .map((s) => `${s.class_name} (${s.completed_students}/${s.target_students})`)
                            .join(' · ')}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="actions" style={{ marginTop: 0, paddingTop: 0, flexShrink: 0 }}>
                  <button
                    disabled={isOpening}
                    onMouseEnter={() => {
                      if (m.file_path) getOrFetchSignedUrl(m.file_path).catch(() => {})
                    }}
                    onClick={() => view(m)}
                  >
                    {isOpening
                      ? 'Membuka...'
                      : profile.role === 'student'
                        ? pct === 100
                          ? '📖 Baca Ulang'
                          : '📖 Baca Materi'
                        : '👁 Pratinjau'}
                  </button>
                  {profile.role === 'teacher' && (
                    <button onClick={() => openReadingSummary(m, true)}>
                      Rekap Baca ({totalCompleted}/{totalTarget})
                    </button>
                  )}
                  {profile.role === 'teacher' && (
                    <button className="danger" onClick={() => setDeleteTarget(m)}>
                      Hapus
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {open && (
        <Modal title="Unggah materi PDF" onClose={() => closeOverlay('upload')}>
          <form onSubmit={save}>
            <Field label="Judul">
              <input name="title" required />
            </Field>
            <Field label="Bab atau topik">
              <input name="chapter" required />
            </Field>
            <Field label="Kelas penerima">
              <select name="classes" multiple required size={6}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <small>Tahan Ctrl untuk memilih beberapa kelas.</small>
            </Field>
            <Field label="Deskripsi">
              <textarea name="description" />
            </Field>
            <Field label="Berkas PDF, maksimal 10 MB">
              <input name="file" type="file" accept="application/pdf,.pdf" required />
            </Field>
            <button className="primary full" disabled={busy}>
              {busy ? 'Mengunggah...' : 'Unggah materi'}
            </button>
          </form>
        </Modal>
      )}

      {summaryModal && profile.role === 'teacher' && (
        <Modal
          title={`Rekap Membaca: ${summaryModal.title}`}
          onClose={() => closeOverlay('summary')}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
            {selectedMaterialSummaries.length > 0 && (
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                {selectedMaterialSummaries.map((s) => (
                  <span key={s.class_id} className="pill">
                    {s.class_name}: {s.completed_students}/{s.target_students} selesai
                  </span>
                ))}
              </div>
            )}

            <div
              style={{
                display: 'flex',
                flexWrap: 'wrap',
                justifyContent: 'space-between',
                alignItems: 'center',
                gap: '8px',
              }}
            >
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button
                  type="button"
                  className={statusFilter === 'all' ? 'primary' : undefined}
                  onClick={() => setStatusFilter('all')}
                >
                  Semua ({studentDetails.length})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'completed' ? 'primary' : undefined}
                  onClick={() => setStatusFilter('completed')}
                >
                  Selesai ({studentDetails.filter((s) => s.status === 'completed').length})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'reading' ? 'primary' : undefined}
                  onClick={() => setStatusFilter('reading')}
                >
                  Sedang Baca ({studentDetails.filter((s) => s.status === 'reading').length})
                </button>
                <button
                  type="button"
                  className={statusFilter === 'not_started' ? 'primary' : undefined}
                  onClick={() => setStatusFilter('not_started')}
                >
                  Belum Baca ({studentDetails.filter((s) => s.status === 'not_started').length})
                </button>
              </div>

              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                <button
                  type="button"
                  disabled={loadingDetails || filteredDetails.length === 0}
                  onClick={exportReadingCsv}
                >
                  📥 Unduh CSV
                </button>
                <button
                  type="button"
                  disabled={loadingDetails}
                  onClick={() => openReadingSummary(summaryModal, false)}
                >
                  {loadingDetails ? 'Memuat...' : '↻ Segarkan'}
                </button>
              </div>
            </div>

            {detailsError && <p style={{ color: '#b91c1c', margin: 0 }}>{detailsError}</p>}

            {loadingDetails ? (
              <p>Memuat daftar progres santri...</p>
            ) : filteredDetails.length === 0 ? (
              <Empty text="Tidak ada data santri pada filter ini." />
            ) : (
              <div className="table-wrap" style={{ maxHeight: '380px' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Nama Santri</th>
                      <th>Kelas</th>
                      <th>Status</th>
                      <th>Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDetails.map((row) => (
                      <tr key={row.student_id}>
                        <td style={{ fontWeight: 600 }}>{row.full_name}</td>
                        <td>{row.class_name}</td>
                        <td>
                          {row.status === 'completed' && (
                            <span className="status graded">✓ Selesai (100%)</span>
                          )}
                          {row.status === 'reading' && (
                            <span className="status pending">
                              Sedang baca ({Math.round(row.progress_percent)}%)
                            </span>
                          )}
                          {row.status === 'not_started' && (
                            <span className="status">Belum dibaca</span>
                          )}
                        </td>
                        <td style={{ fontSize: '0.8rem' }}>
                          {row.status === 'completed'
                            ? formatDateTime(row.completed_at)
                            : row.status === 'reading'
                              ? formatDateTime(row.last_read_at)
                              : '-'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </Modal>
      )}

      {viewer && profile.role === 'student' && (
        <Suspense
          fallback={
            <div className="reader-overlay">
              <div
                className="reader-shell"
                style={{ padding: '24px', textAlign: 'center', justifyContent: 'center' }}
              >
                <p>Menyiapkan penampil PDF...</p>
              </div>
            </div>
          }
        >
          <MaterialPdfReader
            materialId={viewer.material.id}
            title={viewer.material.title}
            url={viewer.url}
            initialProgress={readingProgress.find((item) => item.material_id === viewer.material.id)}
            onProgressChanged={onReadingProgressChanged}
            onClose={() => closeOverlay('viewer')}
          />
        </Suspense>
      )}

      {viewer && profile.role !== 'student' && (
        <Modal title={viewer.material.title} onClose={() => closeOverlay('viewer')}>
          <iframe className="pdf-viewer" src={viewer.url} />
          <a className="primary inline" href={viewer.url} target="_blank" rel="noreferrer">
            Buka di tab baru
          </a>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Materi PDF"
        message={`Hapus permanen materi "${deleteTarget?.title || ''}"?`}
        confirmText="Hapus Materi"
        danger
        onConfirm={async () => {
          const target = deleteTarget
          setDeleteTarget(null)
          if (!target) return
          try {
            await deleteMaterial(target)
            toastSuccess('Materi PDF berhasil dihapus.')
            reload()
          } catch (err) {
            toastError(err instanceof Error ? err.message : 'Gagal menghapus materi.')
          }
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}
