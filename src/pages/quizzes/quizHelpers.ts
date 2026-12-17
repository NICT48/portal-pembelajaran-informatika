import type { DraftQuestion, Quiz, QuizAttempt } from '../../lib/quizzes'
import { date, downloadCsvFile } from '../../lib/format'

export const OPTION_LETTERS = ['A', 'B', 'C', 'D']

export function emptyDraftQuestion(): DraftQuestion {
  return {
    question_text: '',
    options: ['', '', '', ''],
    correct_index: 0,
  }
}

function hashSeed(input: string): number {
  let h = 2166136261
  for (let i = 0; i < input.length; i++) {
    h ^= input.charCodeAt(i)
    h = Math.imul(h, 16777619)
  }
  return h >>> 0
}

export function seededShuffle<T>(items: T[], seedStr: string): T[] {
  const result = [...items]
  let seed = hashSeed(seedStr)
  for (let i = result.length - 1; i > 0; i--) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0
    const j = seed % (i + 1)
    ;[result[i], result[j]] = [result[j], result[i]]
  }
  return result
}

export function formatSeconds(totalSeconds: number) {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60)
  const secs = Math.max(0, totalSeconds) % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

export function downloadAttemptsCsv(
  quiz: Quiz,
  attempts: QuizAttempt[],
  classMap: Map<string, string>
) {
  const headers = [
    'No',
    'Nama Santri',
    'Email',
    'Kelas',
    'Jawaban Benar',
    'Total Soal',
    'Skor',
    'Status KKM',
    'Waktu Selesai',
  ]

  const rows = attempts.map((a, idx) => [
    idx + 1,
    a.profiles?.full_name || '-',
    a.profiles?.email || '-',
    a.profiles?.class_id ? classMap.get(a.profiles.class_id) || '-' : '-',
    a.correct_count,
    a.total_questions,
    a.score,
    a.score >= quiz.passing_score ? 'Lulus KKM' : 'Di Bawah KKM',
    date(a.submitted_at),
  ])

  const slug = quiz.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')
  downloadCsvFile(`nilai-kuis-${slug}.csv`, headers, rows)
}

export type QuizDraft = {
  answers: Record<string, number>
  endsAt: number
  savedAt: number
}

function quizDraftKey(studentId: string, quizId: string) {
  return `portal_quiz_draft:${studentId}:${quizId}`
}

export function readQuizDraft(studentId: string, quizId: string): QuizDraft | null {
  try {
    const raw = window.localStorage.getItem(quizDraftKey(studentId, quizId))
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<QuizDraft>
    if (
      !parsed ||
      typeof parsed.endsAt !== 'number' ||
      typeof parsed.answers !== 'object' ||
      !parsed.answers
    ) {
      return null
    }
    if (parsed.endsAt <= Date.now()) {
      window.localStorage.removeItem(quizDraftKey(studentId, quizId))
      return null
    }
    return {
      answers: parsed.answers as Record<string, number>,
      endsAt: parsed.endsAt,
      savedAt: typeof parsed.savedAt === 'number' ? parsed.savedAt : Date.now(),
    }
  } catch {
    return null
  }
}

export function writeQuizDraft(studentId: string, quizId: string, draft: QuizDraft) {
  try {
    window.localStorage.setItem(quizDraftKey(studentId, quizId), JSON.stringify(draft))
  } catch {
    // Abaikan jika penyimpanan browser penuh atau mode privat membatasi localStorage
  }
}

export function clearQuizDraft(studentId: string, quizId: string) {
  try {
    window.localStorage.removeItem(quizDraftKey(studentId, quizId))
  } catch {
    // Abaikan
  }
}
