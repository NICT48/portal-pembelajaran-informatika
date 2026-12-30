import type { Material } from '../../lib/types'
import type { ReadingStatus } from '../../lib/readingProgress'

export function parseChapterLabel(rawName: string, index: number) {
  const trimmed = rawName.trim()
  const match = trimmed.match(/^(BAB\s*[0-9IVXivx]+)\s*[:.\-–]?\s*(.*)$/i)
  if (match) {
    const badge = match[1].toUpperCase().replace(/\s+/g, ' ')
    const rest = match[2].trim()
    return {
      badge,
      heading: rest || badge,
    }
  }
  if (trimmed === 'Materi Umum') {
    return {
      badge: 'UMUM',
      heading: 'Materi Umum',
    }
  }
  return {
    badge: `BAB ${index + 1}`,
    heading: trimmed,
  }
}

export const URL_CACHE_TTL_MS = 45 * 60 * 1000
export const NEW_CHAPTER_VALUE = '__NEW_CHAPTER__'

export type OverlayType = 'viewer' | 'summary' | 'upload' | 'edit'

export type ChapterGroup = {
  name: string
  items: Material[]
  classIds: string[]
  classNames: string[]
}

export type CachedUrlEntry = {
  url: string
  expiresAt: number
}

export type UrlCacheMap = Map<string, CachedUrlEntry>
export type PendingUrlMap = Map<string, Promise<string>>

export const STUDENT_FILTER_TABS: { key: 'all' | ReadingStatus; label: string }[] = [
  { key: 'all', label: 'Semua' },
  { key: 'not_started', label: 'Belum Dibaca' },
  { key: 'reading', label: 'Sedang Dibaca' },
  { key: 'completed', label: 'Selesai' },
]

const YT_ID_RE = /^[a-zA-Z0-9_-]{11}$/

/**
 * Mengekstrak ID video YouTube (11 karakter) dari berbagai format URL resmi:
 * youtube.com/watch?v=..., youtu.be/..., youtube.com/embed/..., youtube-nocookie.com/embed/...,
 * atau youtube.com/shorts/...
 */
export function extractYouTubeId(rawUrl: string | null | undefined): string | null {
  if (!rawUrl) return null
  const trimmed = rawUrl.trim()
  if (!trimmed) return null
  try {
    const parsed = new URL(trimmed)
    const host = parsed.hostname.replace(/^www\./, '').toLowerCase()
    if (host === 'youtu.be') {
      const id = parsed.pathname.split('/').filter(Boolean)[0] || ''
      return YT_ID_RE.test(id) ? id : null
    }
    if (host === 'youtube.com' || host === 'm.youtube.com' || host === 'youtube-nocookie.com') {
      if (parsed.pathname === '/watch') {
        const id = parsed.searchParams.get('v') || ''
        return YT_ID_RE.test(id) ? id : null
      }
      const parts = parsed.pathname.split('/').filter(Boolean)
      if ((parts[0] === 'embed' || parts[0] === 'shorts' || parts[0] === 'live') && parts[1]) {
        return YT_ID_RE.test(parts[1]) ? parts[1] : null
      }
    }
    return null
  } catch {
    return null
  }
}

export function getYouTubeEmbedUrl(videoId: string): string {
  return `https://www.youtube-nocookie.com/embed/${videoId}?rel=0&modestbranding=1&autoplay=1`
}

export function getYouTubeThumbUrl(videoId: string): string {
  return `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`
}

export function getMaterialFormatLabel(m: Material): 'PDF + Video' | 'Video' | 'PDF' {
  const hasPdf = Boolean(m.file_path)
  const hasVideo = Boolean(extractYouTubeId(m.video_url))
  if (hasPdf && hasVideo) return 'PDF + Video'
  if (hasVideo) return 'Video'
  return 'PDF'
}
