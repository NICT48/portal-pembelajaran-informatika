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
