import { supabase } from './supabase'

export interface Quiz {
  id: string
  title: string
  description: string | null
  class_ids: string[]
  duration_minutes: number
  passing_score: number
  due_at: string | null
  is_published: boolean
  created_by: string
  created_at: string
}

export interface QuizQuestion {
  id: string
  quiz_id: string
  question_text: string
  options: string[]
  correct_index: number
  order_index: number
}

export interface QuizAttempt {
  id: string
  quiz_id: string
  student_id: string
  answers: Record<string, number>
  score: number
  correct_count: number
  total_questions: number
  submitted_at: string
  profiles?: {
    full_name: string
    email?: string
    class_id?: string | null
  } | null
}

export interface DraftQuestion {
  question_text: string
  options: [string, string, string, string]
  correct_index: number
}

export async function listQuizzes(): Promise<Quiz[]> {
  const { data, error } = await supabase
    .from('quizzes')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw error
  return (data || []) as Quiz[]
}

export async function listQuizQuestions(quizId: string): Promise<QuizQuestion[]> {
  const { data, error } = await supabase
    .from('quiz_questions')
    .select('*')
    .eq('quiz_id', quizId)
    .order('order_index', { ascending: true })
  if (error) throw error
  return ((data || []) as Array<QuizQuestion & { options: unknown }>).map((row) => ({
    ...row,
    options: Array.isArray(row.options) ? row.options.map(String) : [],
  }))
}

export async function listQuizAttempts(quizId?: string): Promise<QuizAttempt[]> {
  let query = supabase
    .from('quiz_attempts')
    .select('*, profiles(full_name, email, class_id)')
    .order('submitted_at', { ascending: false })

  if (quizId) {
    query = query.eq('quiz_id', quizId)
  }

  const { data, error } = await query
  if (error) throw error
  return (data || []) as QuizAttempt[]
}

export async function createQuizWithQuestions(
  input: {
    title: string
    description: string
    class_ids: string[]
    duration_minutes: number
    passing_score: number
    due_at: string | null
    is_published: boolean
    created_by: string
  },
  questions: DraftQuestion[]
): Promise<string> {
  if (questions.length === 0) {
    throw new Error('Minimal harus ada 1 butir soal pilihan ganda.')
  }

  const { data: created, error: quizErr } = await supabase
    .from('quizzes')
    .insert({
      title: input.title,
      description: input.description || null,
      class_ids: input.class_ids,
      duration_minutes: input.duration_minutes,
      passing_score: input.passing_score,
      due_at: input.due_at || null,
      is_published: input.is_published,
      created_by: input.created_by,
    })
    .select('id')
    .single()

  if (quizErr || !created) {
    throw quizErr || new Error('Gagal membuat kuis.')
  }

  const quizId = String(created.id)
  const questionRows = questions.map((q, idx) => ({
    quiz_id: quizId,
    question_text: q.question_text.trim(),
    options: q.options.map((opt) => opt.trim()),
    correct_index: q.correct_index,
    order_index: idx + 1,
  }))

  const { error: qErr } = await supabase.from('quiz_questions').insert(questionRows)
  if (qErr) {
    await supabase.from('quizzes').delete().eq('id', quizId).catch(() => {})
    throw qErr
  }

  return quizId
}

export async function toggleQuizPublished(id: string, is_published: boolean) {
  const { error } = await supabase
    .from('quizzes')
    .update({ is_published })
    .eq('id', id)
  if (error) throw error
}

export async function deleteQuiz(id: string) {
  const { error } = await supabase.from('quizzes').delete().eq('id', id)
  if (error) throw error
}

export async function submitQuizAttempt(input: {
  quiz_id: string
  student_id: string
  answers: Record<string, number>
  score: number
  correct_count: number
  total_questions: number
}) {
  const { error } = await supabase.from('quiz_attempts').upsert(
    {
      quiz_id: input.quiz_id,
      student_id: input.student_id,
      answers: input.answers,
      score: input.score,
      correct_count: input.correct_count,
      total_questions: input.total_questions,
      submitted_at: new Date().toISOString(),
    },
    { onConflict: 'quiz_id,student_id' }
  )
  if (error) throw error
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const result: string[] = []
  let current = ''
  let inQuotes = false

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"'
        i++
      } else {
        inQuotes = !inQuotes
      }
    } else if (ch === delimiter && !inQuotes) {
      result.push(current.trim())
      current = ''
    } else {
      current += ch
    }
  }
  result.push(current.trim())
  return result
}

export function parseQuestionsCsv(rawText: string): DraftQuestion[] {
  const lines = rawText
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean)

  if (lines.length === 0) return []

  const firstLine = lines[0]
  const delimiter =
    (firstLine.match(/;/g) || []).length > (firstLine.match(/,/g) || []).length ? ';' : ','

  const parsed: DraftQuestion[] = []

  for (let idx = 0; idx < lines.length; idx++) {
    const cols = parseCsvLine(lines[idx], delimiter)
    if (cols.length < 6) continue

    // Lewati baris header jika terdeteksi
    if (
      idx === 0 &&
      /pertanyaan|soal|question/i.test(cols[0]) &&
      /kunci|jawaban|answer/i.test(cols[5])
    ) {
      continue
    }

    const question_text = cols[0]
    const optA = cols[1]
    const optB = cols[2]
    const optC = cols[3]
    const optD = cols[4]
    const keyRaw = cols[5].toUpperCase().replace(/[^A-D1-4]/g, '')

    if (!question_text || !optA || !optB || !optC || !optD) continue

    let correct_index = 0
    if (keyRaw === 'B' || keyRaw === '2') correct_index = 1
    else if (keyRaw === 'C' || keyRaw === '3') correct_index = 2
    else if (keyRaw === 'D' || keyRaw === '4') correct_index = 3

    parsed.push({
      question_text,
      options: [optA, optB, optC, optD],
      correct_index,
    })
  }

  return parsed
}

export function downloadQuizTemplateCsv() {
  const sampleRows = [
    ['Pertanyaan', 'Opsi A', 'Opsi B', 'Opsi C', 'Opsi D', 'Kunci (A/B/C/D)'],
    [
      'Perangkat keras komputer yang berfungsi sebagai otak pemrosesan data adalah...',
      'RAM',
      'CPU (Processor)',
      'Harddisk',
      'Monitor',
      'B',
    ],
    [
      'Bilangan biner 1010 jika dikonversi ke sistem desimal bernilai...',
      '8',
      '9',
      '10',
      '12',
      'C',
    ],
  ]

  const csv =
    '\uFEFF' +
    sampleRows
      .map((r) =>
        r
          .map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell))
          .join(',')
      )
      .join('\r\n')

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = 'template-soal-kuis-informatika.csv'
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
