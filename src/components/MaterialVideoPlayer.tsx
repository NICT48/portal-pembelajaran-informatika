import { useCallback, useEffect, useRef, useState } from 'react'
import {
  extractYouTubeId,
  getYouTubeThumbUrl,
} from '../pages/materials/materialHelpers'
import {
  saveReadingProgress,
  type ReadingProgress,
} from '../lib/readingProgress'

type YTPlayerInstance = {
  playVideo: () => void
  pauseVideo: () => void
  seekTo: (seconds: number, allowSeekAhead?: boolean) => void
  getCurrentTime: () => number
  getDuration: () => number
  mute: () => void
  unMute: () => void
  isMuted: () => boolean
  setPlaybackRate: (rate: number) => void
  destroy: () => void
}

type YTStateEvent = { data: number }

type YTNamespace = {
  Player: new (
    element: HTMLElement | string,
    options: {
      videoId: string
      host?: string
      playerVars?: Record<string, number | string>
      events?: {
        onReady?: (ev: { target: YTPlayerInstance }) => void
        onStateChange?: (ev: YTStateEvent) => void
      }
    }
  ) => YTPlayerInstance
  PlayerState?: {
    ENDED: number
    PLAYING: number
    PAUSED: number
    BUFFERING: number
  }
}

declare global {
  interface Window {
    YT?: YTNamespace
    onYouTubeIframeAPIReady?: () => void
  }
}

let ytApiPromise: Promise<YTNamespace> | null = null

function loadYouTubeIframeApi(): Promise<YTNamespace> {
  if (typeof window === 'undefined') {
    return Promise.reject(new Error('Browser environment required.'))
  }
  if (window.YT?.Player) {
    return Promise.resolve(window.YT)
  }
  if (ytApiPromise) return ytApiPromise

  ytApiPromise = new Promise<YTNamespace>((resolve, reject) => {
    const existing = document.querySelector('script[data-yt-iframe-api="true"]')
    const prevCallback = window.onYouTubeIframeAPIReady

    window.onYouTubeIframeAPIReady = () => {
      prevCallback?.()
      if (window.YT?.Player) resolve(window.YT)
      else reject(new Error('Gagal memuat YouTube Player API.'))
    }

    if (!existing) {
      const script = document.createElement('script')
      script.src = 'https://www.youtube.com/iframe_api'
      script.async = true
      script.dataset.ytIframeApi = 'true'
      script.onerror = () => {
        ytApiPromise = null
        reject(new Error('Gagal memuat skrip YouTube Player.'))
      }
      document.head.appendChild(script)
    }
  })

  return ytApiPromise
}

function formatClock(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00'
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
}

const SPEED_OPTIONS = [1, 1.25, 1.5, 2]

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
  const stageRef = useRef<HTMLDivElement | null>(null)
  const mountRef = useRef<HTMLDivElement | null>(null)
  const playerRef = useRef<YTPlayerInstance | null>(null)

  const [started, setStarted] = useState(false)
  const [focusMode, setFocusMode] = useState(true)
  const [ready, setReady] = useState(false)
  const [playing, setPlaying] = useState(false)
  const [ended, setEnded] = useState(false)
  const [buffering, setBuffering] = useState(false)
  const [muted, setMuted] = useState(false)
  const [currentTime, setCurrentTime] = useState(0)
  const [duration, setDuration] = useState(0)
  const [speedIdx, setSpeedIdx] = useState(0)
  const [apiError, setApiError] = useState('')

  const [saving, setSaving] = useState(false)
  const [completed, setCompleted] = useState(initialProgress?.status === 'completed')
  const [statusError, setStatusError] = useState('')

  useEffect(() => {
    setCompleted(initialProgress?.status === 'completed')
  }, [initialProgress?.status])

  // Aktifkan mode fokus 1 layar penuh (menyatu dengan header, tanpa scrollbar)
  useEffect(() => {
    if (focusMode) {
      document.body.setAttribute('data-exam-focus', 'true')
      document.body.setAttribute('data-video-focus', 'true')
    } else {
      document.body.removeAttribute('data-exam-focus')
      document.body.removeAttribute('data-video-focus')
    }
    return () => {
      document.body.removeAttribute('data-exam-focus')
      document.body.removeAttribute('data-video-focus')
    }
  }, [focusMode])

  // Inisialisasi YouTube IFrame API saat siswa menekan tombol Putar
  useEffect(() => {
    if (!started || !videoId) return
    let cancelled = false
    setApiError('')
    setBuffering(true)

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !mountRef.current) return
        // Buat elemen target baru agar aman di React StrictMode
        mountRef.current.innerHTML = ''
        const target = document.createElement('div')
        mountRef.current.appendChild(target)

        playerRef.current = new YT.Player(target, {
          videoId,
          host: 'https://www.youtube-nocookie.com',
          playerVars: {
            autoplay: 1,
            controls: 0,
            disablekb: 1,
            fs: 0,
            iv_load_policy: 3,
            modestbranding: 1,
            playsinline: 1,
            rel: 0,
          },
          events: {
            onReady: (ev) => {
              if (cancelled) return
              setReady(true)
              setBuffering(false)
              setDuration(ev.target.getDuration() || 0)
              setMuted(ev.target.isMuted())
              ev.target.playVideo()
            },
            onStateChange: (ev) => {
              if (cancelled) return
              const state = ev.data
              // 0: ENDED, 1: PLAYING, 2: PAUSED, 3: BUFFERING
              setPlaying(state === 1)
              setBuffering(state === 3)
              setEnded(state === 0)
              const d = playerRef.current?.getDuration() || 0
              if (d > 0) setDuration(d)
              if (state === 0 && d > 0) setCurrentTime(d)
            },
          },
        })
      })
      .catch((err) => {
        if (cancelled) return
        setBuffering(false)
        setApiError(err instanceof Error ? err.message : 'Gagal memuat pemutar video.')
      })

    return () => {
      cancelled = true
      try {
        playerRef.current?.destroy()
      } catch {
        // Abaikan error teardown iframe
      }
      playerRef.current = null
      setReady(false)
      setPlaying(false)
      setBuffering(false)
    }
  }, [started, videoId])

  // Sinkronisasi waktu berjalan setiap 250ms saat video diputar
  useEffect(() => {
    if (!ready) return
    const timer = window.setInterval(() => {
      const p = playerRef.current
      if (!p) return
      const ct = p.getCurrentTime()
      const d = p.getDuration()
      if (Number.isFinite(ct)) setCurrentTime(ct)
      if (Number.isFinite(d) && d > 0) setDuration(d)
    }, 250)
    return () => window.clearInterval(timer)
  }, [ready])

  const togglePlay = useCallback(() => {
    const p = playerRef.current
    if (!p || !ready) return
    if (ended) {
      p.seekTo(0, true)
      p.playVideo()
      setEnded(false)
      return
    }
    if (playing) p.pauseVideo()
    else p.playVideo()
  }, [ready, playing, ended])

  const toggleMute = useCallback(() => {
    const p = playerRef.current
    if (!p || !ready) return
    if (muted) {
      p.unMute()
      setMuted(false)
    } else {
      p.mute()
      setMuted(true)
    }
  }, [ready, muted])

  const cycleSpeed = useCallback(() => {
    const p = playerRef.current
    if (!p || !ready) return
    const nextIdx = (speedIdx + 1) % SPEED_OPTIONS.length
    setSpeedIdx(nextIdx)
    p.setPlaybackRate(SPEED_OPTIONS[nextIdx])
  }, [ready, speedIdx])

  const toggleFullscreen = useCallback(() => {
    const el = stageRef.current
    if (!el) return
    if (document.fullscreenElement) {
      void document.exitFullscreen()
    } else if (el.requestFullscreen) {
      void el.requestFullscreen()
    }
  }, [])

  const seekBy = useCallback(
    (delta: number) => {
      const p = playerRef.current
      if (!p || !ready || duration <= 0) return
      const next = Math.min(duration, Math.max(0, currentTime + delta))
      p.seekTo(next, true)
      setCurrentTime(next)
      if (ended && next < duration) setEnded(false)
    },
    [ready, duration, currentTime, ended]
  )

  const handleSeekInput = (value: number) => {
    const p = playerRef.current
    if (!p || !ready) return
    p.seekTo(value, true)
    setCurrentTime(value)
    if (ended && value < duration) setEnded(false)
  }

  // Pintasan keyboard (Escape, Space, Panah Kiri/Kanan, M, F)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName
      if (tag === 'INPUT' || tag === 'TEXTAREA') return
      if (e.key === 'Escape') {
        if (!document.fullscreenElement) onClose()
        return
      }
      if (!started || !ready) return
      if (e.key === ' ') {
        e.preventDefault()
        togglePlay()
      } else if (e.key === 'ArrowRight') {
        e.preventDefault()
        seekBy(10)
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault()
        seekBy(-10)
      } else if (e.key.toLowerCase() === 'm') {
        toggleMute()
      } else if (e.key.toLowerCase() === 'f') {
        toggleFullscreen()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose, started, ready, togglePlay, seekBy, toggleMute, toggleFullscreen])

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

  const progressPct = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0

  return (
    <div className={`video-player-wrap ${focusMode ? 'is-focus' : 'is-normal'}`}>
      <header className="video-unified-bar">
        <div className="video-player-title">
          <span className="video-tag">VIDEO</span>
          <h2 title={title}>{title}</h2>
        </div>

        <div className="video-player-actions">
          {isStudent && videoId && (
            <button
              type="button"
              className={completed ? 'ghost' : 'primary'}
              disabled={saving || completed}
              onClick={handleMarkCompleted}
            >
              {completed ? '✓ Selesai' : saving ? 'Menyimpan...' : '✓ Tandai Selesai'}
            </button>
          )}
          {hasPdf && onSwitchToPdf && (
            <button type="button" className="ghost" onClick={onSwitchToPdf}>
              Buku PDF
            </button>
          )}
          <button
            type="button"
            className="ghost"
            onClick={() => setFocusMode((prev) => !prev)}
          >
            {focusMode ? 'Tampilkan Menu' : 'Mode Fokus'}
          </button>
          <button type="button" onClick={onClose}>
            Tutup
          </button>
        </div>
      </header>

      <div className="video-stage-area">
        {statusError && (
          <p className="notice error video-inline-notice">{statusError}</p>
        )}

        {!videoId ? (
          <p className="notice error video-inline-notice">
            Tautan video YouTube tidak valid. Silakan hubungi Guru untuk memperbarui tautan materi ini.
          </p>
        ) : (
          <div className="yt-custom-stage" ref={stageRef}>
            <div className="yt-custom-screen">
              {!started ? (
                <button
                  type="button"
                  className="yt-facade"
                  onClick={() => setStarted(true)}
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
              ) : (
                <>
                  <div className="yt-api-mount" ref={mountRef} />

                  {/* Pelindung klik transparan: mencegah siswa mengklik logo/judul/rekomendasi YouTube */}
                  <div
                    className="yt-click-shield"
                    onClick={togglePlay}
                    onDoubleClick={toggleFullscreen}
                    aria-hidden="true"
                  />

                  {buffering && !apiError && (
                    <div className="yt-state-overlay" aria-live="polite">
                      <span className="yt-spinner" />
                    </div>
                  )}

                  {apiError && (
                    <div className="yt-state-overlay yt-state-solid">
                      <p>{apiError}</p>
                      <button type="button" className="primary" onClick={() => setStarted(false)}>
                        Coba Lagi
                      </button>
                    </div>
                  )}

                  {/* Penutup bersih saat jeda (menyembunyikan panel "More videos" YouTube) */}
                  {ready && !playing && !ended && !buffering && !apiError && (
                    <button
                      type="button"
                      className="yt-state-overlay yt-state-pause"
                      onClick={togglePlay}
                      aria-label="Lanjutkan pemutaran video"
                    >
                      <span className="yt-play-btn">▶</span>
                      <span className="yt-play-caption">Dijeda · Klik untuk melanjutkan</span>
                    </button>
                  )}

                  {/* Penutup bersih saat selesai (menyembunyikan rekomendasi akhir YouTube) */}
                  {ended && (
                    <div className="yt-state-overlay yt-state-solid">
                      <p className="yt-ended-title">Video selesai diputar</p>
                      <div className="yt-ended-actions">
                        <button type="button" onClick={togglePlay}>
                          ↺ Putar Ulang
                        </button>
                        {isStudent && !completed && (
                          <button
                            type="button"
                            className="primary"
                            disabled={saving}
                            onClick={handleMarkCompleted}
                          >
                            {saving ? 'Menyimpan...' : '✓ Tandai Selesai'}
                          </button>
                        )}
                      </div>
                    </div>
                  )}
                </>
              )}
            </div>

            {/* Bar Kontrol Buatan Portal (tanpa tombol YouTube / Copy Link / More Videos) */}
            {started && (
              <div className="yt-ctrl-bar" aria-label="Kontrol pemutar video">
                <button
                  type="button"
                  className="yt-ctrl-btn"
                  onClick={togglePlay}
                  disabled={!ready}
                  aria-label={playing ? 'Jeda video' : 'Putar video'}
                  title={playing ? 'Jeda (Spasi)' : 'Putar (Spasi)'}
                >
                  {playing ? '❚❚' : '▶'}
                </button>

                <span className="yt-ctrl-time">
                  {formatClock(currentTime)} / {formatClock(duration)}
                </span>

                <div className="yt-ctrl-seek-wrap">
                  <input
                    type="range"
                    className="yt-ctrl-seek"
                    min={0}
                    max={duration > 0 ? duration : 100}
                    step={0.5}
                    value={duration > 0 ? currentTime : 0}
                    disabled={!ready || duration <= 0}
                    onChange={(e) => handleSeekInput(Number(e.target.value))}
                    aria-label="Geser posisi video"
                    style={{
                      background: `linear-gradient(to right, var(--accent) ${progressPct}%, rgba(255,255,255,0.22) ${progressPct}%)`,
                    }}
                  />
                </div>

                <button
                  type="button"
                  className="yt-ctrl-btn yt-ctrl-speed"
                  onClick={cycleSpeed}
                  disabled={!ready}
                  title="Kecepatan putar"
                  aria-label={`Kecepatan ${SPEED_OPTIONS[speedIdx]}x`}
                >
                  {SPEED_OPTIONS[speedIdx]}x
                </button>

                <button
                  type="button"
                  className="yt-ctrl-btn"
                  onClick={toggleMute}
                  disabled={!ready}
                  aria-label={muted ? 'Nyalakan suara' : 'Bisukan suara'}
                  title={muted ? 'Nyalakan suara (M)' : 'Bisukan suara (M)'}
                >
                  {muted ? '🔇' : '🔊'}
                </button>

                <button
                  type="button"
                  className="yt-ctrl-btn"
                  onClick={toggleFullscreen}
                  aria-label="Layar penuh"
                  title="Layar penuh (F)"
                >
                  ⛶
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  )
}
