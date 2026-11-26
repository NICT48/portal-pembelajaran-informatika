import { useEffect, useRef, useState } from 'react'
import { Document, Page, pdfjs } from 'react-pdf'
import 'react-pdf/dist/Page/AnnotationLayer.css'
import 'react-pdf/dist/Page/TextLayer.css'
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
  const [zoom, setZoom] = useState(1)
  const [saving, setSaving] = useState(false)
  const [message, setMessage] = useState('')
  const lastSavedPage = useRef(initialProgress?.current_page || 0)

  async function persist(nextPage = page, forceComplete = false) {
    if (!totalPages || saving) return
    if (!forceComplete && nextPage <= lastSavedPage.current) return
    setSaving(true)
    setMessage('')
    try {
      const result = await saveReadingProgress(materialId, nextPage, totalPages, forceComplete)
      lastSavedPage.current = Math.max(lastSavedPage.current, result.current_page)
      onProgressChanged(result)
      if (result.status === 'completed') setMessage('✓ Materi ditandai selesai dibaca.')
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Progres gagal disimpan.')
    } finally {
      setSaving(false)
    }
  }

  useEffect(() => {
    if (!totalPages) return
    const timer = window.setTimeout(() => persist(page), 1200)
    return () => window.clearTimeout(timer)
  }, [page, totalPages])

  async function nextPage() {
    const next = Math.min(totalPages, page + 1)
    setPage(next)
    if (next === totalPages) await persist(next, true)
  }

  return (
    <div className="reader-overlay">
      <div className="reader-shell">
        <header className="reader-header">
          <div>
            <b>{title}</b>
            <small>Halaman {page} dari {totalPages || '...'}</small>
          </div>
          <div className="reader-actions">
            <button onClick={() => setZoom(value => Math.max(.7, value - .1))}>−</button>
            <span>{Math.round(zoom * 100)}%</span>
            <button onClick={() => setZoom(value => Math.min(1.7, value + .1))}>+</button>
            <a href={url} target="_blank" rel="noreferrer">Tab baru</a>
            <button onClick={onClose}>×</button>
          </div>
        </header>

        {message && <div className="reader-message">{message}</div>}

        <main className="reader-document">
          <Document
            file={url}
            loading={<p>Memuat PDF...</p>}
            error={<p>PDF gagal ditampilkan. Gunakan tombol Tab baru.</p>}
            onLoadSuccess={({ numPages }) => {
              setTotalPages(numPages)
              setPage(Math.min(initialProgress?.current_page || 1, numPages))
            }}
          >
            <Page pageNumber={page} scale={zoom} />
          </Document>
        </main>

        <footer className="reader-footer">
          <button disabled={page <= 1} onClick={() => setPage(value => Math.max(1, value - 1))}>← Sebelumnya</button>
          <div className="reader-progress-bar"><span style={{ width: totalPages ? `${(page / totalPages) * 100}%` : '0%' }} /></div>
          {page < totalPages ? (
            <button onClick={nextPage}>Berikutnya →</button>
          ) : (
            <button className="complete-button" disabled={saving} onClick={() => persist(page, true)}>
              {saving ? 'Menyimpan...' : '✓ Tandai selesai membaca'}
            </button>
          )}
        </footer>
      </div>
    </div>
  )
}
