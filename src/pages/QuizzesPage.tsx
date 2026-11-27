import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClassRoom, Profile } from '../lib/types'
import {
  createQuizWithQuestions,
  deleteQuiz,
  downloadQuizTemplateCsv,
  listQuizAttempts,
  listQuizQuestions,
  listQuizzes,
  parseQuestionsCsv,
  submitQuizAttempt,
  toggleQuizPublished,
  type DraftQuestion,
  type Quiz,
  type QuizAttempt,
  type QuizQuestion,
} from '../lib/quizzes'
import { date, Empty, Field, Modal, PageHead } from '../components/UI'
import { ConfirmDialog, useToast } from '../components/Toast'

const OPTION_LETTERS = ['A', 'B', 'C', 'D']

function emptyDraftQuestion(): DraftQuestion {
  return {
    question_text: '',
    options: ['', '', '', ''],
    correct_index: 0,
  }
}

function formatSeconds(totalSeconds: number) {
  const mins = Math.floor(Math.max(0, totalSeconds) / 60)
  const secs = Math.max(0, totalSeconds) % 60
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`
}

function downloadAttemptsCsv(quiz: Quiz, attempts: QuizAttempt[], classMap: Map<string, string>) {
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

  const bom = String.fromCharCode(0xfeff)
  const csv =
    bom +
    [headers, ...rows]
      .map((r) =>
        r
          .map((cell) => {
            const s = cell == null ? '' : String(cell)
            return s.includes('"') || s.includes(',') || s.includes('\n') || s.includes('\r')
              ? `"${s.replace(/"/g, '""')}"`
              : s
          })
          .join(',')
      )
      .join('\r\n')

  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = `nilai-kuis-${quiz.title.toLowerCase().replace(/[^a-z0-9]+/g, '-')}.csv`
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export default function QuizzesPage({
  profile,
  classes,
}: {
  profile: Profile
  classes: ClassRoom[]
}) {
  const { toastSuccess, toastError } = useToast()
  const isTeacher = profile.role === 'teacher'
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [attempts, setAttempts] = useState<QuizAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  // State dialog konfirmasi modern
  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmText?: string
    danger?: boolean
    onConfirm: () => void
  } | null>(null)

  // State Pembuatan Kuis (Guru)
  const [createOpen, setCreateOpen] = useState(false)
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([emptyDraftQuestion()])
  const [csvText, setCsvText] = useState('')
  const [savingQuiz, setSavingQuiz] = useState(false)

  // State Pratinjau Soal & Rekap Nilai (Guru)
  const [previewQuiz, setPreviewQuiz] = useState<Quiz | null>(null)
  const [previewQuestions, setPreviewQuestions] = useState<QuizQuestion[]>([])
  const [resultsQuiz, setResultsQuiz] = useState<Quiz | null>(null)
  const [resultsAttempts, setResultsAttempts] = useState<QuizAttempt[]>([])
  const [loadingModal, setLoadingModal] = useState(false)

  // State Pengerjaan Kuis (Santri)
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null)
  const [activeQuestions, setActiveQuestions] = useState<QuizQuestion[]>([])
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0)
  const [studentAnswers, setStudentAnswers] = useState<Record<string, number>>({})
  const [secondsLeft, setSecondsLeft] = useState<number>(0)
  const [submittingQuiz, setSubmittingQuiz] = useState(false)
  const questionRefs = useRef<Array<HTMLDivElement | null>>([])

  // State Review Hasil Kuis (Santri)
  const [reviewData, setReviewData] = useState<{
    quiz: Quiz
    attempt: QuizAttempt
    questions: QuizQuestion[]
  } | null>(null)

  const classMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of classes) m.set(c.id, c.name)
    return m
  }, [classes])

  const loadAll = useCallback(async () => {
    setLoading(true)
    setError('')
    try {
      const [qList, aList] = await Promise.all([listQuizzes(), listQuizAttempts()])
      setQuizzes(qList)
      setAttempts(aList)
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Gagal memuat data kuis. Pastikan tabel kuis sudah siap di Supabase.'
      )
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadAll()
  }, [loadAll])

  const submitStudentAnswersNow = useCallback(async () => {
    if (!activeQuiz || submittingQuiz) return
    setSubmittingQuiz(true)
    try {
      let correctCount = 0
      for (const q of activeQuestions) {
        if (studentAnswers[q.id] === q.correct_index) {
          correctCount += 1
        }
      }
      const total = activeQuestions.length
      const score = total > 0 ? Math.round((correctCount / total) * 100) : 0

      await submitQuizAttempt({
        quiz_id: activeQuiz.id,
        student_id: profile.id,
        answers: studentAnswers,
        score,
        correct_count: correctCount,
        total_questions: total,
      })

      const finishedQuiz = activeQuiz
      const finishedQuestions = activeQuestions
      const finishedAnswers = { ...studentAnswers }

      setActiveQuiz(null)
      setActiveQuestions([])
      await loadAll()
      toastSuccess(`Kuis selesai! Skor akhir Anda: ${score}`)

      setReviewData({
        quiz: finishedQuiz,
        questions: finishedQuestions,
        attempt: {
          id: 'latest',
          quiz_id: finishedQuiz.id,
          student_id: profile.id,
          answers: finishedAnswers,
          score,
          correct_count: correctCount,
          total_questions: total,
          submitted_at: new Date().toISOString(),
        },
      })
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal mengirim hasil kuis.')
    } finally {
      setSubmittingQuiz(false)
    }
  }, [
    activeQuiz,
    activeQuestions,
    studentAnswers,
    submittingQuiz,
    profile.id,
    loadAll,
    toastSuccess,
    toastError,
  ])

  const requestFinishStudentQuiz = useCallback(
    (autoSubmit = false) => {
      if (!activeQuiz || submittingQuiz) return
      if (autoSubmit) {
        submitStudentAnswersNow()
        return
      }
      const answeredCount = Object.keys(studentAnswers).length
      const msg =
        answeredCount < activeQuestions.length
          ? `Baru ${answeredCount} dari ${activeQuestions.length} soal yang dijawab. Yakin ingin mengakhiri dan mengirim jawaban kuis sekarang?`
          : `Seluruh ${activeQuestions.length} soal telah dijawab. Kirim jawaban sekarang untuk melihat skor?`

      setConfirmState({
        title: 'Kirim Jawaban Kuis',
        message: msg,
        confirmText: 'Kirim Jawaban',
        onConfirm: () => {
          setConfirmState(null)
          submitStudentAnswersNow()
        },
      })
    },
    [activeQuiz, activeQuestions.length, studentAnswers, submittingQuiz, submitStudentAnswersNow]
  )

  useEffect(() => {
    if (!activeQuiz) return
    if (secondsLeft <= 0) {
      requestFinishStudentQuiz(true)
      return
    }
    const timer = window.setInterval(() => {
      setSecondsLeft((prev) => prev - 1)
    }, 1000)
    return () => window.clearInterval(timer)
  }, [activeQuiz, secondsLeft, requestFinishStudentQuiz])

  function jumpToQuestion(idx: number) {
    setCurrentQuestionIdx(idx)
    const el = questionRefs.current[idx]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
    }
  }

  function handleImportCsvText(textToParse: string) {
    const parsed = parseQuestionsCsv(textToParse)
    if (parsed.length === 0) {
      toastError(
        'Format CSV tidak dikenali. Gunakan 6 kolom: Pertanyaan, Opsi A, Opsi B, Opsi C, Opsi D, Kunci (A/B/C/D).'
      )
      return
    }
    setDraftQuestions((prev) => {
      const nonEmpty = prev.filter((q) => q.question_text.trim() !== '')
      return [...nonEmpty, ...parsed]
    })
    setCsvText('')
    toastSuccess(`Berhasil mengimpor ${parsed.length} butir soal ke daftar soal kuis.`)
  }

  async function handleCsvFileUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const text = await file.text()
    handleImportCsvText(text)
    e.target.value = ''
  }

  async function handleCreateQuiz(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (savingQuiz) return

    const validQuestions = draftQuestions.filter(
      (q) =>
        q.question_text.trim() !== '' &&
        q.options.every((opt) => opt.trim() !== '')
    )

    if (validQuestions.length === 0) {
      toastError('Isi minimal 1 soal lengkap beserta keempat pilihan jawaban A, B, C, dan D.')
      return
    }

    setSavingQuiz(true)
    try {
      const f = new FormData(e.currentTarget)
      const title = String(f.get('title') || '').trim()
      const description = String(f.get('description') || '').trim()
      const class_ids = f.getAll('classes').map(String)
      const duration_minutes = Math.max(1, Number(f.get('duration_minutes') || 30))
      const passing_score = Math.min(100, Math.max(0, Number(f.get('passing_score') || 75)))
      const dueRaw = String(f.get('due_at') || '').trim()
      const is_published = f.get('is_published') === 'on'

      await createQuizWithQuestions(
        {
          title,
          description,
          class_ids,
          duration_minutes,
          passing_score,
          due_at: dueRaw ? new Date(dueRaw).toISOString() : null,
          is_published,
          created_by: profile.id,
        },
        validQuestions
      )

      setCreateOpen(false)
      setDraftQuestions([emptyDraftQuestion()])
      setCsvText('')
      toastSuccess(`Kuis "${title}" (${validQuestions.length} soal) berhasil disimpan.`)
      await loadAll()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal menyimpan kuis.')
    } finally {
      setSavingQuiz(false)
    }
  }

  async function handleOpenPreview(q: Quiz) {
    setPreviewQuiz(q)
    setLoadingModal(true)
    try {
      setPreviewQuestions(await listQuizQuestions(q.id))
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal memuat soal kuis.')
    } finally {
      setLoadingModal(false)
    }
  }

  async function handleOpenResults(q: Quiz) {
    setResultsQuiz(q)
    setLoadingModal(true)
    try {
      setResultsAttempts(await listQuizAttempts(q.id))
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal memuat hasil nilai kuis.')
    } finally {
      setLoadingModal(false)
    }
  }

  function handleStartQuiz(q: Quiz) {
    if (q.due_at && Date.now() > new Date(q.due_at).getTime()) {
      toastError('Maaf, batas waktu pengerjaan kuis ini sudah berakhir.')
      return
    }
    setConfirmState({
      title: 'Mulai Mengerjakan Kuis',
      message: `Mulai kuis "${q.title}"?\n\n• Durasi pengerjaan: ${q.duration_minutes} menit\n• Nilai langsung keluar otomatis setelah selesai.`,
      confirmText: 'Mulai Sekarang',
      onConfirm: async () => {
        setConfirmState(null)
        setLoadingModal(true)
        try {
          const qs = await listQuizQuestions(q.id)
          if (qs.length === 0) {
            toastError('Kuis ini belum memiliki butir soal.')
            return
          }
          setStudentAnswers({})
          setCurrentQuestionIdx(0)
          setActiveQuestions(qs)
          setSecondsLeft(q.duration_minutes * 60)
          setActiveQuiz(q)
        } catch (err) {
          toastError(err instanceof Error ? err.message : 'Gagal memuat soal kuis.')
        } finally {
          setLoadingModal(false)
        }
      },
    })
  }

  async function handleReviewAttempt(q: Quiz, attempt: QuizAttempt) {
    setLoadingModal(true)
    try {
      const qs = await listQuizQuestions(q.id)
      setReviewData({ quiz: q, attempt, questions: qs })
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal membuka pembahasan hasil kuis.')
    } finally {
      setLoadingModal(false)
    }
  }

  return (
    <>
      <PageHead
        title={isTeacher ? 'Kuis Pilihan Ganda' : 'Kuis & Latihan Soal'}
        text={
          isTeacher
            ? 'Buat evaluasi pilihan ganda otomatis, impor soal dari CSV, dan pantau skor santri secara instan.'
            : 'Kerjakan kuis pilihan ganda sesuai waktu yang ditentukan dan lihat hasil penilaian otomatis.'
        }
        action={
          isTeacher ? (
            <button type="button" className="primary" onClick={() => setCreateOpen(true)}>
              + Buat Kuis Baru
            </button>
          ) : undefined
        }
      />

      {error && <p style={{ color: '#b91c1c' }}>{error}</p>}

      {loading ? (
        <p style={{ color: '#64748b' }}>Memuat daftar kuis...</p>
      ) : quizzes.length === 0 ? (
        <Empty text="Belum ada kuis tersedia." />
      ) : (
        <div className="list">
          {quizzes.map((q) => {
            const targetNames = q.class_ids
              .map((id) => classMap.get(id))
              .filter(Boolean)
              .join(', ')
            const myAttempt = !isTeacher
              ? attempts.find((a) => a.quiz_id === q.id && a.student_id === profile.id)
              : undefined
            const quizAttemptsCount = isTeacher
              ? attempts.filter((a) => a.quiz_id === q.id).length
              : 0
            const isExpired = q.due_at ? Date.now() > new Date(q.due_at).getTime() : false

            return (
              <article className="list-item" key={q.id}>
                <div>
                  <div
                    style={{
                      display: 'flex',
                      flexWrap: 'wrap',
                      gap: '6px',
                      alignItems: 'center',
                      marginBottom: '4px',
                    }}
                  >
                    <span className="pill">⏱ {q.duration_minutes} menit</span>
                    <span className="pill">KKM {q.passing_score}</span>
                    {isTeacher && (
                      <span className={`status ${q.is_published ? 'graded' : 'pending'}`}>
                        {q.is_published ? 'Tayang' : 'Draf'}
                      </span>
                    )}
                    {targetNames && <span className="pill">{targetNames}</span>}
                  </div>
                  <h3>{q.title}</h3>
                  {q.description && <p>{q.description}</p>}
                  <small>
                    {q.due_at ? `Batas waktu: ${date(q.due_at)}` : 'Tanpa batas tanggal'}
                    {isTeacher ? ` · ${quizAttemptsCount} santri sudah mengerjakan` : ''}
                  </small>
                </div>

                <div className="actions">
                  {isTeacher ? (
                    <>
                      <button type="button" onClick={() => handleOpenResults(q)}>
                        📊 Hasil ({quizAttemptsCount})
                      </button>
                      <button type="button" onClick={() => handleOpenPreview(q)}>
                        👁 Soal
                      </button>
                      <button
                        type="button"
                        onClick={async () => {
                          try {
                            await toggleQuizPublished(q.id, !q.is_published)
                            toastSuccess(
                              !q.is_published
                                ? 'Kuis berhasil diterbitkan ke santri.'
                                : 'Kuis disembunyikan ke mode draf.'
                            )
                            loadAll()
                          } catch (err) {
                            toastError(
                              err instanceof Error ? err.message : 'Gagal mengubah status kuis.'
                            )
                          }
                        }}
                      >
                        {q.is_published ? 'Sembunyikan' : 'Terbitkan'}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() =>
                          setConfirmState({
                            title: 'Hapus Kuis Permanen',
                            message: `Hapus permanen kuis "${q.title}" beserta seluruh soal dan nilai santri?`,
                            confirmText: 'Hapus Kuis',
                            danger: true,
                            onConfirm: async () => {
                              setConfirmState(null)
                              try {
                                await deleteQuiz(q.id)
                                toastSuccess('Kuis berhasil dihapus.')
                                loadAll()
                              } catch (err) {
                                toastError(
                                  err instanceof Error ? err.message : 'Gagal menghapus kuis.'
                                )
                              }
                            },
                          })
                        }
                      >
                        Hapus
                      </button>
                    </>
                  ) : myAttempt ? (
                    <>
                      <span
                        className={`status ${
                          myAttempt.score >= q.passing_score ? 'graded' : 'pending'
                        }`}
                      >
                        Nilai: {myAttempt.score} (
                        {myAttempt.score >= q.passing_score ? 'Lulus' : 'Remedial'})
                      </span>
                      <button
                        type="button"
                        disabled={loadingModal}
                        onClick={() => handleReviewAttempt(q, myAttempt)}
                      >
                        Lihat Hasil
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="primary"
                      disabled={isExpired || loadingModal}
                      onClick={() => handleStartQuiz(q)}
                    >
                      {isExpired ? 'Waktu Habis' : 'Mulai Kuis'}
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Modal Buat Kuis Baru (Guru) */}
      {createOpen && isTeacher && (
        <Modal title="Buat Kuis Pilihan Ganda" onClose={() => !savingQuiz && setCreateOpen(false)}>
          <form onSubmit={handleCreateQuiz}>
            <Field label="Judul Kuis">
              <input
                name="title"
                placeholder="Contoh: Ulangan Harian Bab 1 — Berpikir Komputasional"
                required
              />
            </Field>
            <Field label="Deskripsi / Petunjuk (Opsional)">
              <textarea name="description" rows={2} placeholder="Petunjuk singkat pengerjaan kuis..." />
            </Field>
            <Field label="Kelas Penerima">
              <select name="classes" multiple required size={4}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <small>Tahan Ctrl untuk memilih beberapa kelas.</small>
            </Field>

            <div style={{ display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '10px' }}>
              <Field label="Durasi (Menit)">
                <input name="duration_minutes" type="number" min="1" max="180" defaultValue="30" required />
              </Field>
              <Field label="Nilai KKM">
                <input name="passing_score" type="number" min="0" max="100" defaultValue="75" required />
              </Field>
            </div>

            <Field label="Batas Akhir Pengerjaan (Opsional)">
              <input name="due_at" type="datetime-local" />
            </Field>

            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '14px',
                fontSize: '0.9rem',
                cursor: 'pointer',
              }}
            >
              <input type="checkbox" name="is_published" defaultChecked style={{ width: 'auto' }} />
              <span>Langsung terbitkan kuis ke santri</span>
            </label>

            {/* Panel Impor Cepat CSV */}
            <div className="sub-panel">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '8px',
                }}
              >
                <b style={{ fontSize: '0.9rem' }}>⚡ Impor Soal Cepat via CSV</b>
                <button type="button" onClick={downloadQuizTemplateCsv}>
                  📥 Unduh Template CSV
                </button>
              </div>
              <small style={{ display: 'block', color: '#64748b', marginBottom: '8px' }}>
                Format kolom: <code>Pertanyaan, Opsi A, Opsi B, Opsi C, Opsi D, Kunci (A/B/C/D)</code>
              </small>
              <input
                type="file"
                accept=".csv,text/csv"
                onChange={handleCsvFileUpload}
                style={{ marginBottom: '8px' }}
              />
              <textarea
                rows={3}
                value={csvText}
                onChange={(e) => setCsvText(e.target.value)}
                placeholder="Atau tempel baris CSV soal di sini..."
              />
              {csvText.trim() && (
                <button
                  type="button"
                  style={{ marginTop: '6px' }}
                  onClick={() => handleImportCsvText(csvText)}
                >
                  + Masukkan Soal dari Teks CSV
                </button>
              )}
            </div>

            {/* Daftar Butir Soal */}
            <div style={{ marginBottom: '12px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  marginBottom: '8px',
                }}
              >
                <b>Daftar Soal ({draftQuestions.length} butir)</b>
                <button
                  type="button"
                  onClick={() => setDraftQuestions((prev) => [...prev, emptyDraftQuestion()])}
                >
                  + Tambah Soal
                </button>
              </div>

              <div
                style={{
                  display: 'flex',
                  flexDirection: 'column',
                  gap: '12px',
                  maxHeight: '340px',
                  overflowY: 'auto',
                  paddingRight: '4px',
                }}
              >
                {draftQuestions.map((dq, qIdx) => (
                  <div key={qIdx} className="question-box">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: '6px',
                      }}
                    >
                      <b>Soal #{qIdx + 1}</b>
                      {draftQuestions.length > 1 && (
                        <button
                          type="button"
                          className="danger"
                          onClick={() =>
                            setDraftQuestions((prev) => prev.filter((_, i) => i !== qIdx))
                          }
                        >
                          Hapus
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      placeholder="Tulis pertanyaan..."
                      value={dq.question_text}
                      onChange={(e) => {
                        const val = e.target.value
                        setDraftQuestions((prev) =>
                          prev.map((item, i) =>
                            i === qIdx ? { ...item, question_text: val } : item
                          )
                        )
                      }}
                      required
                    />
                    <div
                      style={{
                        display: 'grid',
                        gridTemplateColumns: '1fr 1fr',
                        gap: '6px',
                        marginTop: '8px',
                      }}
                    >
                      {OPTION_LETTERS.map((letter, optIdx) => (
                        <div
                          key={letter}
                          style={{ display: 'flex', alignItems: 'center', gap: '6px' }}
                        >
                          <input
                            type="radio"
                            name={`correct_${qIdx}`}
                            checked={dq.correct_index === optIdx}
                            onChange={() =>
                              setDraftQuestions((prev) =>
                                prev.map((item, i) =>
                                  i === qIdx ? { ...item, correct_index: optIdx } : item
                                )
                              )
                            }
                            title={`Tandai opsi ${letter} sebagai kunci jawaban`}
                            style={{ width: 'auto' }}
                          />
                          <input
                            placeholder={`Opsi ${letter}`}
                            value={dq.options[optIdx]}
                            onChange={(e) => {
                              const val = e.target.value
                              setDraftQuestions((prev) =>
                                prev.map((item, i) => {
                                  if (i !== qIdx) return item
                                  const nextOpts = [...item.options] as [
                                    string,
                                    string,
                                    string,
                                    string,
                                  ]
                                  nextOpts[optIdx] = val
                                  return { ...item, options: nextOpts }
                                })
                              )
                            }}
                            required
                          />
                        </div>
                      ))}
                    </div>
                    <small style={{ color: '#0f766e', display: 'block', marginTop: '4px' }}>
                      Kunci jawaban dipilih: <b>Opsi {OPTION_LETTERS[dq.correct_index]}</b>
                    </small>
                  </div>
                ))}
              </div>
            </div>

            <button className="primary full" disabled={savingQuiz}>
              {savingQuiz ? 'Menyimpan Kuis...' : `Simpan Kuis (${draftQuestions.length} Soal)`}
            </button>
          </form>
        </Modal>
      )}

      {/* Modal Pratinjau Soal (Guru) */}
      {previewQuiz && (
        <Modal title={`Pratinjau Soal — ${previewQuiz.title}`} onClose={() => setPreviewQuiz(null)}>
          {loadingModal ? (
            <p>Memuat butir soal...</p>
          ) : (
            <div style={{ display: 'flex', flexDirection: 'column', gap: '12px', maxHeight: '460px', overflowY: 'auto' }}>
              {previewQuestions.map((q, idx) => (
                <div key={q.id} className="sub-panel" style={{ marginBottom: 0 }}>
                  <b>
                    {idx + 1}. {q.question_text}
                  </b>
                  <ul style={{ margin: '8px 0 0', paddingLeft: '18px' }}>
                    {q.options.map((opt, oIdx) => (
                      <li
                        key={oIdx}
                        style={{
                          fontWeight: oIdx === q.correct_index ? 700 : 400,
                          color: oIdx === q.correct_index ? '#0f766e' : undefined,
                        }}
                      >
                        {OPTION_LETTERS[oIdx]}. {opt} {oIdx === q.correct_index ? '✓ (Kunci)' : ''}
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          )}
        </Modal>
      )}

      {/* Modal Hasil & Rekap Nilai Kuis (Guru) */}
      {resultsQuiz && (
        <Modal title={`Rekap Nilai — ${resultsQuiz.title}`} onClose={() => setResultsQuiz(null)}>
          {loadingModal ? (
            <p>Memuat hasil pengerjaan santri...</p>
          ) : resultsAttempts.length === 0 ? (
            <Empty text="Belum ada santri yang mengerjakan kuis ini." />
          ) : (
            <>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  flexWrap: 'wrap',
                  gap: '8px',
                  marginBottom: '12px',
                }}
              >
                <small style={{ color: '#475569' }}>
                  Peserta: <b>{resultsAttempts.length} santri</b> · Rata-rata:{' '}
                  <b>
                    {(
                      resultsAttempts.reduce((sum, a) => sum + a.score, 0) /
                      resultsAttempts.length
                    ).toFixed(1)}
                  </b>
                </small>
                <button
                  type="button"
                  onClick={() => downloadAttemptsCsv(resultsQuiz, resultsAttempts, classMap)}
                >
                  📥 Unduh Nilai (.CSV)
                </button>
              </div>
              <div className="table-wrap" style={{ maxHeight: '380px', overflowY: 'auto' }}>
                <table>
                  <thead>
                    <tr>
                      <th>Nama Santri</th>
                      <th>Benar</th>
                      <th>Skor</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {resultsAttempts.map((a) => (
                      <tr key={a.id}>
                        <td>
                          <b>{a.profiles?.full_name || '-'}</b>
                        </td>
                        <td>
                          {a.correct_count}/{a.total_questions}
                        </td>
                        <td>
                          <b>{a.score}</b>
                        </td>
                        <td>
                          <span
                            className={`status ${
                              a.score >= resultsQuiz.passing_score ? 'graded' : 'pending'
                            }`}
                          >
                            {a.score >= resultsQuiz.passing_score ? 'Lulus' : 'Remedial'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </Modal>
      )}

      {/* Modal Pengerjaan Kuis Interaktif dengan Palet Nomor Soal (Santri) */}
      {activeQuiz && (
        <Modal
          title={activeQuiz.title}
          onClose={() =>
            setConfirmState({
              title: 'Keluar dari Kuis?',
              message: 'Jawaban yang belum dikirim akan hilang jika Anda menutup jendela kuis sekarang.',
              confirmText: 'Tetap Keluar',
              danger: true,
              onConfirm: () => {
                setConfirmState(null)
                setActiveQuiz(null)
              },
            })
          }
        >
          {/* Bar Status Timer & Jumlah Terjawab */}
          <div className={`quiz-timer-bar ${secondsLeft <= 60 ? 'urgent' : ''}`}>
            <span>
              Terjawab:{' '}
              <b>
                {Object.keys(studentAnswers).length} / {activeQuestions.length}
              </b>
            </span>
            <b>⏱ Sisa Waktu: {formatSeconds(secondsLeft)}</b>
          </div>

          {/* Palet Navigasi Nomor Soal */}
          <div className="quiz-nav-palette" aria-label="Navigasi nomor soal">
            {activeQuestions.map((q, idx) => {
              const isAnswered = typeof studentAnswers[q.id] === 'number'
              const isCurrent = currentQuestionIdx === idx
              return (
                <button
                  key={q.id}
                  type="button"
                  onClick={() => jumpToQuestion(idx)}
                  className={`quiz-num-btn ${isAnswered ? 'answered' : ''} ${
                    isCurrent ? 'current' : ''
                  }`}
                  title={`Soal nomor ${idx + 1}${isAnswered ? ' (Sudah dijawab)' : ' (Belum dijawab)'}`}
                >
                  {idx + 1}
                </button>
              )
            })}
          </div>

          {/* Daftar Soal dengan Kartu Opsi Interaktif */}
          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '14px',
              maxHeight: '390px',
              overflowY: 'auto',
              paddingRight: '4px',
              marginBottom: '14px',
            }}
          >
            {activeQuestions.map((q, idx) => (
              <div
                key={q.id}
                ref={(el) => {
                  questionRefs.current[idx] = el
                }}
                onClick={() => setCurrentQuestionIdx(idx)}
                className={`quiz-question-card ${currentQuestionIdx === idx ? 'focused' : ''}`}
              >
                <div className="quiz-q-head">
                  <span className="pill">Soal {idx + 1}</span>
                  {typeof studentAnswers[q.id] === 'number' && (
                    <span className="status graded">Terjawab</span>
                  )}
                </div>
                <p style={{ margin: '8px 0 12px', fontWeight: 700, lineHeight: 1.55 }}>
                  {q.question_text}
                </p>
                <div className="quiz-options-grid">
                  {q.options.map((opt, oIdx) => {
                    const checked = studentAnswers[q.id] === oIdx
                    return (
                      <label
                        key={oIdx}
                        className={`quiz-option-card ${checked ? 'selected' : ''}`}
                      >
                        <input
                          type="radio"
                          name={`ans_${q.id}`}
                          checked={checked}
                          onChange={() => {
                            setCurrentQuestionIdx(idx)
                            setStudentAnswers((prev) => ({ ...prev, [q.id]: oIdx }))
                          }}
                        />
                        <span className="quiz-option-letter">{OPTION_LETTERS[oIdx]}</span>
                        <span className="quiz-option-text">{opt}</span>
                      </label>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            className="primary full"
            disabled={submittingQuiz}
            onClick={() => requestFinishStudentQuiz(false)}
          >
            {submittingQuiz ? 'Menghitung Nilai...' : 'Selesai & Kirim Jawaban'}
          </button>
        </Modal>
      )}

      {/* Modal Hasil & Pembahasan Otomatis (Santri) */}
      {reviewData && (
        <Modal
          title={`Hasil Kuis — ${reviewData.quiz.title}`}
          onClose={() => setReviewData(null)}
        >
          <div
            className={`quiz-score-banner ${
              reviewData.attempt.score >= reviewData.quiz.passing_score ? 'pass' : 'remedial'
            }`}
          >
            <small>Skor Akhir Anda</small>
            <h2>{reviewData.attempt.score}</h2>
            <p>
              Benar <b>{reviewData.attempt.correct_count}</b> dari{' '}
              <b>{reviewData.attempt.total_questions}</b> soal ·{' '}
              <b>
                {reviewData.attempt.score >= reviewData.quiz.passing_score
                  ? 'Lulus KKM ✓'
                  : `Belum Mencapai KKM (${reviewData.quiz.passing_score})`}
              </b>
            </p>
          </div>

          <div
            style={{
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
              maxHeight: '340px',
              overflowY: 'auto',
            }}
          >
            {reviewData.questions.map((q, idx) => {
              const chosen = reviewData.attempt.answers[q.id]
              const isRight = chosen === q.correct_index
              return (
                <div
                  key={q.id}
                  className={`quiz-review-item ${isRight ? 'right' : 'wrong'}`}
                >
                  <b>
                    {idx + 1}. {q.question_text}
                  </b>
                  <p style={{ margin: '4px 0 0' }}>
                    Jawaban Anda:{' '}
                    <b>
                      {typeof chosen === 'number'
                        ? `${OPTION_LETTERS[chosen]}. ${q.options[chosen]}`
                        : 'Tidak dijawab'}
                    </b>{' '}
                    {isRight ? '✓' : '✗'}
                  </p>
                  {!isRight && (
                    <p style={{ margin: '2px 0 0', fontWeight: 600 }}>
                      Kunci Jawaban:{' '}
                      <b>
                        {OPTION_LETTERS[q.correct_index]}. {q.options[q.correct_index]}
                      </b>
                    </p>
                  )}
                </div>
              )
            })}
          </div>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmText={confirmState?.confirmText}
        danger={confirmState?.danger}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </>
  )
}
