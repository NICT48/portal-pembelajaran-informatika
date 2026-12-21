export type GradeWeights = {
  /** Persentase bobot tugas (0-100) */
  task: number
  /** Persentase bobot kuis (0-100), selalu = 100 - task */
  quiz: number
}

export const DEFAULT_GRADE_WEIGHTS: GradeWeights = {
  task: 50,
  quiz: 50,
}

export const GRADE_WEIGHT_STORAGE_KEY = 'portal_grade_weights_v1'

export function normalizeGradeWeights(taskPercent: number): GradeWeights {
  const safeTask = Number.isFinite(taskPercent)
    ? Math.min(100, Math.max(0, Math.round(taskPercent)))
    : DEFAULT_GRADE_WEIGHTS.task
  return { task: safeTask, quiz: 100 - safeTask }
}

export function loadGradeWeights(): GradeWeights {
  if (typeof window === 'undefined') return DEFAULT_GRADE_WEIGHTS
  try {
    const raw = window.localStorage.getItem(GRADE_WEIGHT_STORAGE_KEY)
    if (!raw) return DEFAULT_GRADE_WEIGHTS
    const parsed = JSON.parse(raw) as Partial<GradeWeights>
    if (typeof parsed.task === 'number') {
      return normalizeGradeWeights(parsed.task)
    }
    return DEFAULT_GRADE_WEIGHTS
  } catch {
    return DEFAULT_GRADE_WEIGHTS
  }
}

export function saveGradeWeights(weights: GradeWeights): GradeWeights {
  const normalized = normalizeGradeWeights(weights.task)
  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(GRADE_WEIGHT_STORAGE_KEY, JSON.stringify(normalized))
    } catch {
      // Abaikan bila penyimpanan lokal penuh atau diblokir browser
    }
  }
  return normalized
}

/**
 * Menghitung Nilai Akhir berbobot dari rata-rata tugas dan rata-rata kuis.
 * - Jika kedua komponen tersedia: (taskAvg * task + quizAvg * quiz) / 100
 * - Jika hanya salah satu tersedia: memakai nilai komponen yang tersedia
 * - Jika keduanya kosong: null
 */
export function computeWeightedFinalScore(
  taskAvg: number | null,
  quizAvg: number | null,
  weights: GradeWeights = DEFAULT_GRADE_WEIGHTS
): number | null {
  if (taskAvg !== null && quizAvg !== null) {
    const { task, quiz } = normalizeGradeWeights(weights.task)
    return (taskAvg * task + quizAvg * quiz) / 100
  }
  if (taskAvg !== null) return taskAvg
  if (quizAvg !== null) return quizAvg
  return null
}
