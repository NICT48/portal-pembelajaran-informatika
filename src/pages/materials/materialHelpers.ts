import type { ClassRoom, Material, Semester } from '../../lib/types'
import type { ReadingProgress, ReadingStatus } from '../../lib/readingProgress'

export const DEFAULT_SEMESTER: Semester = 'genap'
export const DEFAULT_ACADEMIC_YEAR = '2026/2027'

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

export function getMaterialSemester(m: Material): Semester {
  return m.semester === 'ganjil' ? 'ganjil' : 'genap'
}

export function getMaterialAcademicYear(m: Material): string {
  const yr = (m.academic_year || '').trim()
  return yr || DEFAULT_ACADEMIC_YEAR
}

export function getMaterialMeetingNumber(m: Material): number {
  const n = Number(m.meeting_number)
  if (Number.isFinite(n) && n >= 1) return Math.min(30, Math.floor(n))
  return 1
}

export function formatSemesterLabel(semester: Semester): string {
  return semester === 'ganjil' ? 'Semester Ganjil' : 'Semester Genap'
}

export function formatMeetingBadge(meetingNumber: number): string {
  return `P${meetingNumber}`
}

export type MaterialAccessResult = {
  unlocked: boolean
  reason: string
}

/**
 * Evaluasi akses Opsi C (Hybrid):
 * - Jika unlock_override aktif -> selalu terbuka.
 * - Syarat 1 (Guru): meeting_number <= classRoom.active_meeting (jika kelas memiliki active_meeting).
 * - Syarat 2 (Progres Siswa): semua materi di pertemuan sebelumnya (yang terdekat < meeting_number) sudah berstatus 'completed'.
 */
export function evaluateMaterialAccess(
  material: Material,
  classRoom: ClassRoom | null | undefined,
  semesterMaterials: Material[],
  readingProgressMap: Map<string, ReadingProgress>
): MaterialAccessResult {
  if (material.unlock_override) {
    return { unlocked: true, reason: '' }
  }

  const meeting = getMaterialMeetingNumber(material)

  // Syarat 1: Batas pertemuan aktif yang dibuka Guru untuk kelas ini
  const classActiveMeeting =
    typeof classRoom?.active_meeting === 'number' && classRoom.active_meeting >= 1
      ? classRoom.active_meeting
      : null

  if (classActiveMeeting !== null && meeting > classActiveMeeting) {
    return {
      unlocked: false,
      reason: `Belum dibuka Guru (Pertemuan ${meeting})`,
    }
  }

  // Syarat 2: Pertemuan sebelumnya harus selesai dipelajari oleh siswa
  if (meeting > 1) {
    const earlierMeetings = semesterMaterials
      .filter((item) => item.id !== material.id)
      .map((item) => getMaterialMeetingNumber(item))
      .filter((n) => n < meeting)

    if (earlierMeetings.length > 0) {
      const prevMeeting = Math.max(...earlierMeetings)
      const prevItems = semesterMaterials.filter(
        (item) => getMaterialMeetingNumber(item) === prevMeeting
      )
      const prevCompleted = prevItems.every(
        (item) => readingProgressMap.get(item.id)?.status === 'completed'
      )
      if (!prevCompleted) {
        return {
          unlocked: false,
          reason: `Selesaikan Pertemuan ${prevMeeting} terlebih dahulu`,
        }
      }
    }
  }

  return { unlocked: true, reason: '' }
}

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
