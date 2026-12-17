import type { Submission } from '../../lib/types'

export type SubmissionWithDue = Submission & {
  is_late?: boolean | null
  assignments?: {
    title: string
    maximum_score?: number
    due_at?: string
  }
}

export function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const e = err as { message?: string; details?: string; hint?: string; code?: string }
    const parts = [e.message, e.details, e.hint].filter(Boolean)
    if (parts.length > 0) {
      return e.code ? `[${e.code}] ${parts.join(' — ')}` : parts.join(' — ')
    }
  }
  return fallback
}

export function formatRemainingDeadline(
  dueAt: string,
  nowMs: number
): { label: string; tone: 'overdue' | 'urgent' | 'normal' } {
  const diffMs = new Date(dueAt).getTime() - nowMs
  if (Number.isNaN(diffMs)) {
    return { label: 'Tenggat aktif', tone: 'normal' }
  }
  if (diffMs <= 0) {
    return { label: 'Tenggat terlewat', tone: 'overdue' }
  }
  const totalMinutes = Math.floor(diffMs / 60000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60

  if (days >= 1) {
    return {
      label: `Sisa ${days} hari ${hours} jam`,
      tone: days <= 1 ? 'urgent' : 'normal',
    }
  }
  if (hours >= 1) {
    return {
      label: `Sisa ${hours} jam ${minutes} mnt`,
      tone: hours < 12 ? 'urgent' : 'normal',
    }
  }
  if (minutes >= 1) {
    return {
      label: `Sisa ${minutes} menit`,
      tone: 'urgent',
    }
  }
  return { label: 'Kurang dari 1 menit', tone: 'urgent' }
}
