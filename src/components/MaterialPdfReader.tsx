import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import { saveReadingProgress, type ReadingProgress } from '../lib/readingProgress'

pdfjs.GlobalWorkerOptions.workerSrc = new URL(
  'pdfjs-dist/build/pdf.worker.min.mjs',
  import.meta.url,
).toString()

export default function MaterialPdfReader({
  materialId,
  title,
  url,
  initialProgress,
  onProgressChanged,
  onClose,
}: {
  materialId: string
  title: string
  url: string
  initialProgress?: ReadingProgress
  onProgressChanged: (progress: ReadingProgress) => void
  onClose: () => void
}) {
  const [totalPages, setTotalPages] = useState(0)
  const [page, setPage] = useState(initialProgress?.current_page || 1)
  const [renderedPage, setRenderedPage] = useState(0)
  const [zoom, setZoom] = useState(1)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const [slowLoad, setSlowLoad] = useState(false)
  const [containerWidth, setContainerWidth] = useState(() =>
    typeof window !== 'undefined' ? Math.min(window.innerWidth - 32, 820) : 720
  )

  const containerRef = useRef<HTMLElement | null>(null)
  const lastSavedPage = useRef(initialProgress?.current_page || 0)
  const savingRef = useRef(false)
  const onProgressChangedRef = useRef(onProgressChanged)

  // Mode Fokus Baca: sembunyikan sidebar, header tetap tampil (sama seperti Mode Fokus Kuis)
  useEffect(() => {
    document.body.dataset.examFocus = 'true'
    return () => {
      delete document.body.dataset.examFocus
    }
  }, [])

  useEffect(() => {
    onProgressChangedRef.current = onProgressChanged
  }, [onProgressChanged])

  // Memoize opsi PDF.js agar tidak memuat ulang dokumen saat state berubah
  // dan mengaktifkan streaming bertahap (range request) untuk file besar
  const pdfOptions = useMemo(
    () => ({
      disableAutoFetch: true,
      disableStream: false,
      rangeChunkSize: 65536,
    }),
    []
  )

  // Batasi DPR maksimal 1.5 agar HP siswa tidak kehabisan RAM saat render canvas
  const cappedDpr = useMemo(() => {
    if (typeof window === 'undefined') return 1
    return Math.min(window.devicePixelRatio || 1, 1.5)
  }, [])

  // Sesuaikan lebar halaman otomatis dengan layar HP/laptop siswa
  useEffect(() => {
    function updateWidth() {
      const elWidth = containerRef.current?.clientWidth
      const rawWidth = elWidth ? elWidth - 24 : window.innerWidth - 32
      setContainerWidth(Math.max(260, Math.min(rawWidth, 820)))
    }
    updateWidth()
    window.addEventListener('resize', updateWidth)
    return () => window.removeEventListener('resize', updateWidth)
  }, [])

  // Reset status render saat URL berubah
  useEffect(() => {
    setRenderedPage(0)
  }, [url])

  // Deteksi jika PDF belum selesai dimuat setelah 8 detik (jaringan lambat)
  useEffect(() => {
    if (totalPages > 0) {
      setSlowLoad(false)
      return
    }
    const slowTimer = window.setTimeout(() => setSlowLoad(true), 8000)
    return () => window.clearTimeout(slowTimer)
  }, [totalPages, url])

  const persist = useCallback(
    async (nextPage: number, forceComplete = false) => {
      if (!totalPages || savingRef.current) return
      if (!forceComplete && nextPage <= lastSavedPage.current) return
      savingRef.current = true
      setSaving(true)
      setMessage('')
      try {
        const result = await saveReadingProgress(materialId, nextPage, totalPages, forceComplete)
        lastSavedPage.current = Math.max(lastSavedPage.current, result.current_page)
        onProgressChangedRef.current(result)
        if (result.status === 'completed') setMessage('✓ Materi ditandai selesai dibaca.')
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Progres gagal disimpan.')
      } finally {
        savingRef.current = false
        setSaving(false)
      }
    },
    [materialId, totalPages]
  )

  // Otomatis kembali ke posisi paling atas setiap berpindah halaman PDF
  useEffect(() => {
    if (containerRef.current) {
      containerRef.current.scrollTo({ top: 0, behavior: 'auto' })
    }
  }, [page])

  useEffect(() => {
    if (!totalPages) return
    const timer = window.setTimeout(() => {
      void persist(page)
    }, 1200)
    return () => window.clearTimeout(timer)
  }, [page, totalPages, persist])

  const nextPage = useCallback(async () => {
    if (!totalPages) return
    const next = Math.min(totalPages, page + 1)
    setPage(next)
    if (next === totalPages) await persist(next, true)
  }, [totalPages, page, persist])

  // Shortcut keyboard Mode Fokus Baca: panah kiri/kanan (halaman), +/- (zoom), Esc (kembali)
  useEffect(() => {
    function handleKeyDown(e: KeyboardEvent) {
      const tag = (e.target as HTMLElement | null)?.tagName?.toLowerCase()
      if (tag === 'input' || tag === 'textarea' || tag === 'select') return

      if (e.key === 'ArrowRight') {
        e.preventDefault()
        void nextPage()
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        setPage((value) => Math.max(1, value - 1))
      } else if (e.key === '+' || e.key === '=') {
        e.preventDefault()
        setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(1))))
      } else if (e.key === '-') {
        e.preventDefault()
        setZoom((value) => Math.max(0.7, Number((value - 0.1).toFixed(1))))
      } else if (e.key === 'Escape') {
        e.preventDefault()
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [nextPage, onClose])

  const renderedWidth = Math.round(containerWidth * zoom)
  const shouldPreloadNext = totalPages > 0 && renderedPage === page && page < totalPages

  return (
    <div className="reader-overlay reader-inline">
      <div className="reader-shell">
        <header className="reader-header">
          <div>
            <b>{title}</b>
            <small>
              Halaman {page} dari {totalPages || '...'}
            </small>
          </div>
          <div className="reader-actions">
            <button
              type="button"
              onClick={() => setZoom((value) => Math.max(0.7, Number((value - 0.1).toFixed(1))))}
            >
              −
            </button>
            <span>{Math.round(zoom * 100)}%</span>
            <button
              type="button"
              onClick={() => setZoom((value) => Math.min(1.6, Number((value + 0.1).toFixed(1))))}
            >
              +
            </button>
            <a href={url} target="_blank" rel="noopener noreferrer">
              Tab baru
            </a>
            <button type="button" className="reader-back-btn" onClick={onClose} aria-label="Kembali ke daftar materi">
              ← Kembali
            </button>
          </div>
        </header>

        {message && <div className="reader-message">{message}</div>}

        <main className="reader-document" ref={containerRef}>
          <Document
            file={url}
            options={pdfOptions}
            loading={
              <div style={{ textAlign: 'center', padding: '24px 16px' }}>
                <p style={{ margin: '0 0 8px', fontWeight: 600 }}>Memuat halaman PDF...</p>
                {slowLoad && (
                  <div style={{ fontSize: '0.88rem', color: '#475569' }}>
                    <p style={{ margin: '0 0 10px' }}>
                      Koneksi terdeteksi lambat atau file berukuran besar.
                    </p>
                    <a
                      href={url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="primary inline"
                    >
                      Buka langsung di Tab Baru
                    </a>
                  </div>
                )}
              </div>
            }
            error={
              <div style={{ textAlign: 'center', padding: '24px 16px' }}>
                <p className="notice error" style={{ margin: '0 0 10px' }}>
                  PDF gagal ditampilkan di penampil ringan.
                </p>
                <a href={url} target="_blank" rel="noopener noreferrer" className="primary inline">
                  Buka PDF di Tab Baru
                </a>
              </div>
            }
            onLoadSuccess={({ numPages }) => {
              setTotalPages(numPages)
              setPage(Math.min(initialProgress?.current_page || 1, numPages))
            }}
          >
            <Page
              pageNumber={page}
              width={renderedWidth}
              devicePixelRatio={cappedDpr}
              renderTextLayer={false}
              renderAnnotationLayer={false}
              onRenderSuccess={() => setRenderedPage(page)}
              loading={<p style={{ padding: '16px' }}>Merender halaman {page}...</p>}
            />

            {/* Muat dan render halaman berikutnya (page + 1) diam-diam setelah halaman aktif tampil */}
            {shouldPreloadNext && (
              <div
                aria-hidden="true"
                style={{
                  position: 'fixed',
                  left: '-9999px',
                  top: 0,
                  width: '1px',
                  height: '1px',
                  overflow: 'hidden',
                  opacity: 0,
                  pointerEvents: 'none',
                }}
              >
                <Page
                  pageNumber={page + 1}
                  width={renderedWidth}
                  devicePixelRatio={cappedDpr}
                  renderTextLayer={false}
                  renderAnnotationLayer={false}
                />
              </div>
            )}
          </Document>
        </main>

        <footer className="reader-footer">
          <button
            type="button"
            disabled={page <= 1}
            onClick={() => setPage((value) => Math.max(1, value - 1))}
          >
            ← Sebelumnya
          </button>
          <div className="reader-progress-bar">
            <span style={{ width: totalPages ? `${(page / totalPages) * 100}%` : '0%' }} />
          </div>
          {page < totalPages ? (
            <button type="button" onClick={nextPage}>
              Berikutnya →
            </button>
          ) : (
            <button
              type="button"
              className="complete-button"
              disabled={saving || !totalPages}
              onClick={() => void persist(page, true)}
            >
              {saving ? 'Menyimpan...' : '✓ Tandai selesai membaca'}
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}

