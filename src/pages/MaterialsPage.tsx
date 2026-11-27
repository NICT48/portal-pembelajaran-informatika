import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
import type { ClassRoom, Material, Profile } from '../lib/types'
import { createMaterial, deleteMaterial, signedUrl } from '../lib/api'
import { Empty, Field, Modal, PageHead, fmt } from '../components/UI'
import ReadingStatusBadge from '../components/ReadingStatusBadge'
import {
  getMaterialStudentReadingDetails,
  getTeacherReadingSummary,
  type ReadingProgress,
  type ReadingStatus,
  type StudentReadingDetail,
  type TeacherReadingSummary,
} from '../lib/readingProgress'

// Lazy load penampil PDF agar mesin PDF.js hanya diunduh saat santri membuka materi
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
  if (/[",\r\n]/.test(str)) {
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
  const csvContent = '\uFEFF' + lines.join('\r\n')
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

const URL_CACHE_TTL_MS = 45 * 60 * 1000 // 45 menit sebelum signed URL disegarkan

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
  const [open, setOpen] = useState(false)
  const [viewer, setViewer] = useState<{ material: Material; url: string } | null>(null)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  // Cache signed URL & deduplikasi permintaan yang sedang berjalan (background prefetch)
  const urlCacheRef = useRef<Map<string, { url: string; expiresAt: number }>>(new Map())
  const pendingUrlRef = useRef<Map<string, Promise<string>>>(new Map())

  // Integrasi tombol Back HP Android untuk menutup pembaca PDF & modal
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

  // State khusus Guru untuk rekap progres baca santri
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

  // Hangatkan cache worker PDF.js khusus untuk santri di latar belakang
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

  // Background prefetch signed URL khusus santri untuk materi yang belum selesai dibaca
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
      // Abaikan diam-diam jika view belum tersedia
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
      reload()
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
      alert(err instanceof Error ? err.message : 'Gagal membuka materi. Periksa koneksi internet Anda.')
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
            : 'Baca materi yang ditujukan untuk kelas Anda.'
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
        <div className="card-grid">
          {materials.map((m) => {
            const matSummaries = summaries.filter((s) => s.material_id === m.id)
            const totalCompleted = matSummaries.reduce((sum, s) => sum + s.completed_students, 0)
            const totalReading = matSummaries.reduce((sum, s) => sum + s.reading_students, 0)
            const totalTarget = matSummaries.reduce((sum, s) => sum + s.target_students, 0)
            const isOpening = openingId === m.id

            return (
              <article className="card" key={m.id}>
                <div className="pdf-icon">PDF</div>
                <span className="pill">{m.chapter || 'Materi'}</span>
                {profile.role === 'student' && (
                  <ReadingStatusBadge
                    progress={readingProgress.find((item) => item.material_id === m.id)}
                  />
                )}
                <h3>{m.title}</h3>
                <p>{m.description}</p>
                <small>
                  {m.file_name} · {m.file_size ? fmt(Math.round(m.file_size / 1024)) + ' KB' : '-'}
                </small>

                {profile.role === 'teacher' && (
                  <div
                    style={{
                      marginTop: '10px',
                      padding: '8px 10px',
                      borderRadius: '8px',
                      background: '#f8fafc',
                      border: '1px solid #e2e8f0',
                      fontSize: '0.85rem',
                    }}
                  >
                    <div style={{ fontWeight: 600, color: '#0f766e' }}>
                      ✓ Selesai membaca: {totalCompleted} / {totalTarget} santri
                    </div>
                    {totalReading > 0 && (
                      <div style={{ color: '#b45309', fontSize: '0.8rem', marginTop: '2px' }}>
                        • {totalReading} santri sedang membaca
                      </div>
                    )}
                    {matSummaries.length > 0 && (
                      <div style={{ color: '#475569', fontSize: '0.78rem', marginTop: '4px' }}>
                        {matSummaries
                          .map((s) => `${s.class_name} (${s.completed_students}/${s.target_students})`)
                          .join(' · ')}
                      </div>
                    )}
                  </div>
                )}

                <div className="actions">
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
                        ? 'Baca Materi'
                        : 'Pratinjau'}
                  </button>
                  {profile.role === 'teacher' && (
                    <button onClick={() => openReadingSummary(m, true)}>
                      Rekap Baca ({totalCompleted}/{totalTarget})
                    </button>
                  )}
                  {profile.role === 'teacher' && (
                    <button
                      className="danger"
                      onClick={async () => {
                        if (confirm('Hapus materi ini?')) {
                          await deleteMaterial(m)
                          reload()
                        }
                      }}
                    >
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

            {detailsError && (
              <p style={{ color: '#b91c1c', margin: 0 }}>{detailsError}</p>
            )}

            {loadingDetails ? (
              <p>Memuat daftar progres santri...</p>
            ) : filteredDetails.length === 0 ? (
              <Empty text="Tidak ada data santri pada filter ini." />
            ) : (
              <div style={{ overflowX: 'auto', maxHeight: '380px' }}>
                <table
                  style={{
                    width: '100%',
                    borderCollapse: 'collapse',
                    fontSize: '0.88rem',
                  }}
                >
                  <thead>
                    <tr
                      style={{
                        textAlign: 'left',
                        borderBottom: '2px solid #e2e8f0',
                        background: '#f8fafc',
                      }}
                    >
                      <th style={{ padding: '8px' }}>Nama Santri</th>
                      <th style={{ padding: '8px' }}>Kelas</th>
                      <th style={{ padding: '8px' }}>Status</th>
                      <th style={{ padding: '8px' }}>Waktu</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredDetails.map((row) => (
                      <tr
                        key={row.student_id}
                        style={{ borderBottom: '1px solid #e2e8f0' }}
                      >
                        <td style={{ padding: '8px', fontWeight: 500 }}>{row.full_name}</td>
                        <td style={{ padding: '8px' }}>{row.class_name}</td>
                        <td style={{ padding: '8px' }}>
                          {row.status === 'completed' && (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#dcfce7',
                                color: '#166534',
                                fontWeight: 600,
                                fontSize: '0.8rem',
                              }}
                            >
                              ✓ Selesai (100%)
                            </span>
                          )}
                          {row.status === 'reading' && (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#fef3c7',
                                color: '#92400e',
                                fontWeight: 600,
                                fontSize: '0.8rem',
                              }}
                            >
                              Sedang baca ({Math.round(row.progress_percent)}%)
                            </span>
                          )}
                          {row.status === 'not_started' && (
                            <span
                              style={{
                                display: 'inline-block',
                                padding: '2px 8px',
                                borderRadius: '999px',
                                background: '#f1f5f9',
                                color: '#475569',
                                fontSize: '0.8rem',
                              }}
                            >
                              Belum dibaca
                            </span>
                          )}
                        </td>
                        <td style={{ padding: '8px', color: '#475569', fontSize: '0.8rem' }}>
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
    </>
  )
}
