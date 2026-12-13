import { supabase } from './supabase'
import { downloadCsvFile } from './format'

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

export interface StudentQuizQuestion {
  id: string
  quiz_id: string
  question_text: string
  options: string[]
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

function toReadableError(err: unknown, fallback: string): Error {
  if (err instanceof Error && err.message) return err
  if (err && typeof err === 'object') {
    const e = err as { message?: string; details?: string; hint?: string; code?: string }
    const parts = [e.message, e.details, e.hint].filter(Boolean)
    if (parts.length > 0) {
      return new Error(parts.join(' — ') + (e.code ? ` [${e.code}]` : ''))
    }
  }
  return new Error(fallback)
}

function isMissingRpcError(err: { code?: string; message?: string } | null): boolean {
  if (!err) return false
  return (
    err.code === 'PGRST202' ||
    err.code === '42883' ||
    /could not find the function|does not exist/i.test(err.message || '')
  )
}

function mapStudentQuestions(rows: Array<Record<string, unknown>>): StudentQuizQuestion[] {
  return rows.map((row) => ({
    id: String(row.id),
    quiz_id: String(row.quiz_id),
    question_text: String(row.question_text ?? ''),
    options: Array.isArray(row.options) ? row.options.map(String) : [],
    order_index: Number(row.order_index ?? 0),
  }))
}

function mapQuizQuestions(rows: Array<Record<string, unknown>>): QuizQuestion[] {
  return rows.map((row) => ({
    id: String(row.id),
    quiz_id: String(row.quiz_id),
    question_text: String(row.question_text ?? ''),
    options: Array.isArray(row.options) ? row.options.map(String) : [],
    correct_index: Number(row.correct_index ?? 0),
    order_index: Number(row.order_index ?? 0),
  }))
}

export async function listQuizzes(): Promise<Quiz[]> {
  const { data, error } = await supabase
    .from('quizzes')
    .select('*')
    .order('created_at', { ascending: false })
  if (error) throw toReadableError(error, 'Gagal memuat daftar kuis.')
  return (data || []) as Quiz[]
}

export async function listQuizQuestions(quizId: string): Promise<QuizQuestion[]> {
  const { data, error } = await supabase
    .from('quiz_questions')
    .select('*')
    .eq('quiz_id', quizId)
    .order('order_index', { ascending: true })
  if (error) throw toReadableError(error, 'Gagal memuat soal kuis.')
  return mapQuizQuestions((data || []) as Array<Record<string, unknown>>)
}

export async function listQuizQuestionsForStudent(quizId: string): Promise<StudentQuizQuestion[]> {
  const rpcRes = await supabase.rpc('get_quiz_questions_for_student', { p_quiz_id: quizId })
  if (!rpcRes.error) {
    return mapStudentQuestions((rpcRes.data || []) as Array<Record<string, unknown>>)
  }
  if (!isMissingRpcError(rpcRes.error)) {
    throw toReadableError(rpcRes.error, 'Gagal memuat soal kuis.')
  }

  // Fallback jika migrasi 05 belum dijalankan di Supabase
  const { data, error } = await supabase
    .from('quiz_questions')
    .select('id, quiz_id, question_text, options, order_index')
    .eq('quiz_id', quizId)
    .order('order_index', { ascending: true })
  if (error) throw toReadableError(error, 'Gagal memuat soal kuis.')
  return mapStudentQuestions((data || []) as Array<Record<string, unknown>>)
}

export async function listQuizReviewForStudent(quizId: string): Promise<QuizQuestion[]> {
  const rpcRes = await supabase.rpc('get_quiz_review_for_student', { p_quiz_id: quizId })
  if (!rpcRes.error) {
    return mapQuizQuestions((rpcRes.data || []) as Array<Record<string, unknown>>)
  }
  if (!isMissingRpcError(rpcRes.error)) {
    throw toReadableError(rpcRes.error, 'Gagal memuat pembahasan soal kuis.')
  }

  return listQuizQuestions(quizId)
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
  if (error) {
    if (error.code === '42703' || /email/i.test(error.message || '')) {
      let fallbackQuery = supabase
        .from('quiz_attempts')
        .select('*, profiles(full_name, class_id)')
        .order('submitted_at', { ascending: false })
      if (quizId) {
        fallbackQuery = fallbackQuery.eq('quiz_id', quizId)
      }
      const fb = await fallbackQuery
      if (fb.error) throw toReadableError(fb.error, 'Gagal memuat hasil kuis.')
      return (fb.data || []) as QuizAttempt[]
    }
    throw toReadableError(error, 'Gagal memuat hasil kuis.')
  }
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

  let creatorId = (input.created_by || '').trim()
  if (!creatorId) {
    const { data: authData } = await supabase.auth.getUser()
    creatorId = authData.user?.id || ''
  }

  const payload: Record<string, unknown> = {
    title: input.title,
    description: input.description || null,
    class_ids: Array.isArray(input.class_ids) ? input.class_ids : [],
    duration_minutes: input.duration_minutes,
    passing_score: input.passing_score,
    due_at: input.due_at || null,
    is_published: input.is_published,
  }
  if (creatorId) {
    payload.created_by = creatorId
  }

  const { data: created, error: quizErr } = await supabase
    .from('quizzes')
    .insert(payload)
    .select('id')
    .single()

  if (quizErr || !created) {
    throw toReadableError(quizErr, 'Gagal menyimpan data utama kuis.')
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
    await supabase.from('quizzes').delete().eq('id', quizId)
    throw toReadableError(qErr, 'Gagal menyimpan daftar soal kuis.')
  }

  return quizId
}

export async function toggleQuizPublished(id: string, is_published: boolean) {
  const { error } = await supabase
    .from('quizzes')
    .update({ is_published })
    .eq('id', id)
  if (error) throw toReadableError(error, 'Gagal mengubah status terbit kuis.')
}

export async function deleteQuiz(id: string) {
  const { error } = await supabase.from('quizzes').delete().eq('id', id)
  if (error) throw toReadableError(error, 'Gagal menghapus kuis.')
}

export async function submitQuizAttempt(input: {
  quiz_id: string
  student_id: string
  answers: Record<string, number>
}): Promise<QuizAttempt> {
  const rpcRes = await supabase.rpc('submit_quiz_attempt', {
    p_quiz_id: input.quiz_id,
    p_answers: input.answers,
  })

  if (!rpcRes.error && rpcRes.data) {
    return rpcRes.data as QuizAttempt
  }

  if (rpcRes.error && !isMissingRpcError(rpcRes.error)) {
    throw toReadableError(rpcRes.error, 'Gagal mengirim jawaban kuis.')
  }

  // Fallback jika migrasi 05 belum dijalankan di Supabase
  const questions = await listQuizQuestions(input.quiz_id)
  let correctCount = 0
  for (const q of questions) {
    if (input.answers[q.id] === q.correct_index) {
      correctCount += 1
    }
  }
  const total = questions.length
  const score = total > 0 ? Math.round((correctCount / total) * 100) : 0
  const submittedAt = new Date().toISOString()

  const { data, error } = await supabase
    .from('quiz_attempts')
    .upsert(
      {
        quiz_id: input.quiz_id,
        student_id: input.student_id,
        answers: input.answers,
        score,
        correct_count: correctCount,
        total_questions: total,
        submitted_at: submittedAt,
      },
      { onConflict: 'quiz_id,student_id' }
    )
    .select('*')
    .single()

  if (error) throw toReadableError(error, 'Gagal mengirim jawaban kuis.')

  return (
    (data as QuizAttempt | null) || {
      id: 'latest',
      quiz_id: input.quiz_id,
      student_id: input.student_id,
      answers: input.answers,
      score,
      correct_count: correctCount,
      total_questions: total,
      submitted_at: submittedAt,
    }
  )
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
  const cleaned = rawText.charCodeAt(0) === 0xfeff ? rawText.slice(1) : rawText
  const lines = cleaned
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
  const headers = ['Pertanyaan', 'Opsi A', 'Opsi B', 'Opsi C', 'Opsi D', 'Kunci (A/B/C/D)']
  const sampleRows = [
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

  downloadCsvFile('template-soal-kuis-informatika.csv', headers, sampleRows)
}

