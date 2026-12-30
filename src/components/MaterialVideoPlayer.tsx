import { useEffect, useState } from 'react'
import {
  extractYouTubeId,
  getYouTubeEmbedUrl,
  getYouTubeThumbUrl,
} from '../pages/materials/materialHelpers'
import {
  saveReadingProgress,
  type ReadingProgress,
} from '../lib/readingProgress'

export default function MaterialVideoPlayer({
  materialId,
  title,
  videoUrl,
  hasPdf,
  isStudent,
  initialProgress,
  onProgressChanged,
  onSwitchToPdf,
  onClose,
}: {
  materialId: string
  title: string
  videoUrl: string
  hasPdf: boolean
  isStudent: boolean
  initialProgress?: ReadingProgress
  onProgressChanged?: (item: ReadingProgress) => void
  onSwitchToPdf?: () => void
  onClose: () => void
}) {
  const videoId = extractYouTubeId(videoUrl)
  const [playing, setPlaying] = useState(false)
  const [focusMode, setFocusMode] = useState(true)
  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(initialProgress?.status === 'completed')
  const [statusError, setStatusError] = useState('')

  useEffect(() => {
    setCompleted(initialProgress?.status === 'completed')
  }, [initialProgress?.status])

  // Aktifkan Mode Fokus Video (menyembunyikan sidebar seperti Mode Fokus Ujian)
  useEffect(() => {
    if (focusMode) {
      document.body.setAttribute('data-exam-focus', 'true')
    } else {
      document.body.removeAttribute('data-exam-focus')
    }
    return () => {
      document.body.removeAttribute('data-exam-focus')
    }
  }, [focusMode])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  async function handleMarkCompleted() {
    if (!isStudent || saving || completed) return
    setSaving(true)
    setStatusError('')
    try {
      const updated = await saveReadingProgress(materialId, 1, 1, true)
      setCompleted(true)
      onProgressChanged?.(updated)
    } catch (err) {
      setStatusError(err instanceof Error ? err.message : 'Gagal menyimpan progres belajar.')
    } finally {
      setSaving(false)
    }
  }

  return (
    <div className={`video-player-wrap ${focusMode ? 'is-focus' : ''}`}>
      <div className="video-player-shell">
        <header className="video-player-head">
          <div className="video-player-title">
            <span className="video-tag">VIDEO</span>
            <h2>{title}</h2>
          </div>
          <div className="video-player-actions">
            <button
              type="button"
              className="ghost"
              onClick={() => setFocusMode((prev) => !prev)}
            >
              {focusMode ? 'Tampilkan Menu' : 'Mode Fokus'}
            </button>
            {hasPdf && onSwitchToPdf && (
              <button type="button" className="ghost" onClick={onSwitchToPdf}>
                Buka Buku PDF
              </button>
            )}
            <button type="button" onClick={onClose}>
              Tutup
            </button>
          </div>
        </header>

        <div className="video-player-body">
          {!videoId ? (
            <p className="notice error">
              Tautan video YouTube tidak valid. Silakan hubungi Guru untuk memperbarui tautan materi ini.
            </p>
          ) : (
            <div className="video-aspect-box">
              {playing ? (
                <iframe
                  src={getYouTubeEmbedUrl(videoId)}
                  title={`Video Pembelajaran: ${title}`}
                  allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
                  allowFullScreen
                  referrerPolicy="strict-origin-when-cross-origin"
                />
              ) : (
                <button
                  type="button"
                  className="yt-facade"
                  onClick={() => setPlaying(true)}
                  aria-label={`Putar video ${title}`}
                >
                  <img
                    src={getYouTubeThumbUrl(videoId)}
                    alt={`Sampul video ${title}`}
                    loading="eager"
                  />
                  <span className="yt-facade-overlay" aria-hidden="true">
                    <span className="yt-play-btn">▶</span>
                    <span className="yt-play-caption">Putar Video di Dalam Portal</span>
                  </span>
                </button>
              )}
            </div>
          )}

          {statusError && (
            <p className="notice error" style={{ marginTop: '12px' }}>
              {statusError}
            </p>
          )}

          {isStudent && videoId && (
            <div className="video-player-footer">
              <p>
                {completed
                  ? 'Materi ini sudah tercatat selesai pada progres belajar Anda.'
                  : 'Setelah selesai menyimak video, tandai agar progres dan lencana belajar Anda terbarui.'}
              </p>
              <button
                type="button"
                className={completed ? 'ghost' : 'primary'}
                disabled={saving || completed}
                onClick={handleMarkCompleted}
              >
                {completed ? '✓ Sudah Selesai' : saving ? 'Menyimpan...' : 'Tandai Selesai Dipelajari'}
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}
