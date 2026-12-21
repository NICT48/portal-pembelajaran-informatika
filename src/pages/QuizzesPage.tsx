import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ClassRoom, Profile } from '../lib/types'
import {
  createQuizWithQuestions,
  deleteQuiz,
  downloadQuizTemplateCsv,
  listQuizAttempts,
  listQuizQuestions,
  listQuizQuestionsForStudent,
  listQuizReviewForStudent,
  listQuizzes,
  parseQuestionsCsv,
  submitQuizAttempt,
  toggleQuizPublished,
  type DraftQuestion,
  type Quiz,
  type QuizAttempt,
  type QuizQuestion,
  type StudentQuizQuestion,
} from '../lib/quizzes'
import { date } from '../lib/format'
import { Empty, Field, Modal, PageHead } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'
import ClassSelector from '../components/ClassSelector'

import {
  OPTION_LETTERS,
  clearQuizDraft,
  emptyDraftQuestion,
  formatSeconds,
  readQuizDraft,
  seededShuffle,
  writeQuizDraft,
} from './quizzes/quizHelpers'
import {
  QuizPreviewModal,
  QuizResultsModal,
  StudentQuizReviewModal,
} from './quizzes/QuizReviewModals'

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

  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmText?: string
    danger?: boolean
    onConfirm: () => void
  } | null>(null)

  // State Pembuatan Kuis (Guru)
  const [createOpen, setCreateOpen] = useState(false)
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([])
  const [draftQuestions, setDraftQuestions] = useState<DraftQuestion[]>([emptyDraftQuestion()])
  const [csvText, setCsvText] = useState('')
  const [savingQuiz, setSavingQuiz] = useState(false)

  // State Pratinjau Soal & Rekap Nilai (Guru)
  const [previewQuiz, setPreviewQuiz] = useState<Quiz | null>(null)
  const [previewQuestions, setPreviewQuestions] = useState<QuizQuestion[]>([])
  const [resultsQuiz, setResultsQuiz] = useState<Quiz | null>(null)
  const [resultsAttempts, setResultsAttempts] = useState<QuizAttempt[]>([])
  const [resultsQuestions, setResultsQuestions] = useState<QuizQuestion[]>([])
  const [loadingModal, setLoadingModal] = useState(false)

  // State Pengerjaan Kuis (Santri)
  const [activeQuiz, setActiveQuiz] = useState<Quiz | null>(null)
  const [activeQuestions, setActiveQuestions] = useState<StudentQuizQuestion[]>([])
  const [currentQuestionIdx, setCurrentQuestionIdx] = useState<number>(0)
  const [studentAnswers, setStudentAnswers] = useState<Record<string, number>>({})
  const [secondsLeft, setSecondsLeft] = useState<number>(0)
  const [submittingQuiz, setSubmittingQuiz] = useState(false)
  const [tabSwitchCount, setTabSwitchCount] = useState(0)
  const questionRefs = useRef<Array<HTMLDivElement | null>>([])
  const quizEndsAtRef = useRef<number>(0)
  const autoSubmittedRef = useRef<boolean>(false)
  const resumeQuizAttemptedRef = useRef<boolean>(false)
  const activeQuizKey = `portal_active_quiz:${profile.id}`

  // State Review Hasil Kuis (Santri)
  const [reviewData, setReviewData] = useState<{
    quiz: Quiz
    attempt: QuizAttempt
    questions: QuizQuestion[]
  } | null>(null)

  // Mode Fokus Ujian: sembunyikan bilah navigasi samping secara otomatis saat kuis dimulai
  const isExamFocus = Boolean(activeQuiz)
  useEffect(() => {
    if (!isExamFocus) return
    document.body.dataset.examFocus = 'true'
    return () => {
      delete document.body.dataset.examFocus
    }
  }, [isExamFocus])

  // Pencatat pindah tab ringan selama mode fokus ujian (edukatif, tanpa mengunci perangkat)
  useEffect(() => {
    if (!isExamFocus) return
    let leftAt = 0
    function handleVisibilityChange() {
      if (document.hidden) {
        leftAt = Date.now()
      } else if (leftAt > 0) {
        leftAt = 0
        setTabSwitchCount((prev) => {
          const next = prev + 1
          toastError(`Perhatian: Anda terdeteksi keluar dari halaman kuis (${next}x). Tetap fokus pada ujian.`)
          return next
        })
      }
    }
    document.addEventListener('visibilitychange', handleVisibilityChange)
    return () => document.removeEventListener('visibilitychange', handleVisibilityChange)
  }, [isExamFocus, toastError])

  // Simpan otomatis draf jawaban kuis agar tidak hilang saat refresh atau koneksi terputus
  useEffect(() => {
    if (!activeQuiz || quizEndsAtRef.current <= Date.now()) return
    writeQuizDraft(profile.id, activeQuiz.id, {
      answers: studentAnswers,
      endsAt: quizEndsAtRef.current,
      savedAt: Date.now(),
    })
  }, [activeQuiz, studentAnswers, profile.id])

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

  // Pulihkan otomatis Mode Fokus Kuis jika halaman di-refresh saat ujian masih berlangsung
  useEffect(() => {
    if (resumeQuizAttemptedRef.current || loading || activeQuiz || profile.role !== 'student' || quizzes.length === 0) {
      return
    }
    resumeQuizAttemptedRef.current = true
    let savedQuizId: string | null = null
    try {
      savedQuizId = window.sessionStorage.getItem(activeQuizKey)
    } catch {
      return
    }
    if (!savedQuizId) return
    const targetQuiz = quizzes.find((q) => q.id === savedQuizId)
    const draft = targetQuiz ? readQuizDraft(profile.id, targetQuiz.id) : null
    const alreadyDone = targetQuiz
      ? attempts.some((a) => a.quiz_id === targetQuiz.id && a.student_id === profile.id)
      : false
    if (!targetQuiz || !draft || alreadyDone) {
      try { window.sessionStorage.removeItem(activeQuizKey) } catch { /* ignore */ }
      return
    }
    void (async () => {
      try {
        const qs = await listQuizQuestionsForStudent(targetQuiz.id)
        if (qs.length === 0) return
        const validIds = new Set(qs.map((item) => item.id))
        const restoredAnswers: Record<string, number> = {}
        for (const [qid, ans] of Object.entries(draft.answers)) {
          if (validIds.has(qid) && typeof ans === 'number') {
            restoredAnswers[qid] = ans
          }
        }
        const remainingSeconds = Math.max(1, Math.ceil((draft.endsAt - Date.now()) / 1000))
        autoSubmittedRef.current = false
        quizEndsAtRef.current = draft.endsAt
        setTabSwitchCount(0)
        setStudentAnswers(restoredAnswers)
        setCurrentQuestionIdx(0)
        setActiveQuestions(seededShuffle(qs, `${profile.id}:${targetQuiz.id}`))
        setSecondsLeft(remainingSeconds)
        setActiveQuiz(targetQuiz)
        toastSuccess(`Ujian "${targetQuiz.title}" dilanjutkan otomatis (${Object.keys(restoredAnswers).length} jawaban tersimpan).`)
      } catch {
        // Biarkan tetap di daftar kuis jika gagal memuat ulang soal
      }
    })()
  }, [loading, activeQuiz, quizzes, attempts, profile.id, profile.role, activeQuizKey, toastSuccess])

  const submitStudentAnswersNow = useCallback(async () => {
    if (!activeQuiz || submittingQuiz) return
    setSubmittingQuiz(true)
    try {
      const savedAttempt = await submitQuizAttempt({
        quiz_id: activeQuiz.id,
        student_id: profile.id,
        answers: studentAnswers,
      })

      const finishedQuiz = activeQuiz
      const reviewQuestions = await listQuizReviewForStudent(finishedQuiz.id).catch(() => [])

      clearQuizDraft(profile.id, finishedQuiz.id)
      try { window.sessionStorage.removeItem(activeQuizKey) } catch { /* ignore */ }
      setActiveQuiz(null)
      setActiveQuestions([])
      await loadAll()
      toastSuccess(`Kuis selesai! Skor akhir Anda: ${savedAttempt.score}`)

      setReviewData({
        quiz: finishedQuiz,
        questions: reviewQuestions,
        attempt: savedAttempt,
      })
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal mengirim hasil kuis.')
    } finally {
      setSubmittingQuiz(false)
    }
  }, [activeQuiz, studentAnswers, submittingQuiz, profile.id, activeQuizKey, loadAll, toastSuccess, toastError])

  const submitAnswersRef = useRef(submitStudentAnswersNow)
  useEffect(() => {
    submitAnswersRef.current = submitStudentAnswersNow
  }, [submitStudentAnswersNow])

  const requestFinishStudentQuiz = useCallback(
    (autoSubmit = false) => {
      if (!activeQuiz || submittingQuiz) return
      if (autoSubmit) {
        void submitAnswersRef.current()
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
          void submitAnswersRef.current()
        },
      })
    },
    [activeQuiz, activeQuestions.length, studentAnswers, submittingQuiz]
  )

  const activeQuizId = activeQuiz?.id
  useEffect(() => {
    if (!activeQuizId) return

    const syncClock = () => {
      const remaining = Math.max(0, Math.ceil((quizEndsAtRef.current - Date.now()) / 1000))
      setSecondsLeft(remaining)
      if (remaining <= 0 && !autoSubmittedRef.current) {
        autoSubmittedRef.current = true
        void submitAnswersRef.current()
      }
    }

    syncClock()
    const timer = window.setInterval(syncClock, 1000)
    return () => window.clearInterval(timer)
  }, [activeQuizId])

  function jumpToQuestion(idx: number) {
    const clamped = Math.max(0, Math.min(activeQuestions.length - 1, idx))
    setCurrentQuestionIdx(clamped)
    const el = questionRefs.current[clamped]
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'center' })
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

    if (selectedClassIds.length === 0) {
      toastError('Pilih minimal satu kelas penerima kuis terlebih dahulu.')
      return
    }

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
      const duration_minutes = Math.max(1, Number(f.get('duration_minutes') || 30))
      const passing_score = Math.min(100, Math.max(0, Number(f.get('passing_score') || 75)))
      const dueRaw = String(f.get('due_at') || '').trim()
      const is_published = f.get('is_published') === 'on'

      await createQuizWithQuestions(
        {
          title,
          description,
          class_ids: selectedClassIds,
          duration_minutes,
          passing_score,
          due_at: dueRaw ? new Date(dueRaw).toISOString() : null,
          is_published,
          created_by: profile.id,
        },
        validQuestions
      )

      setCreateOpen(false)
      setSelectedClassIds([])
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
      const [attList, qList] = await Promise.all([listQuizAttempts(q.id), listQuizQuestions(q.id)])
      setResultsAttempts(attList)
      setResultsQuestions(qList)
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
      message: `Mulai kuis "${q.title}"?\n\n• Bilah navigasi samping akan disembunyikan otomatis (Mode Fokus Ujian).\n• Durasi pengerjaan: ${q.duration_minutes} menit.\n• Nilai langsung keluar otomatis setelah selesai.`,
      confirmText: 'Mulai Sekarang',
      onConfirm: async () => {
        setConfirmState(null)
        setLoadingModal(true)
        try {
          const qs = await listQuizQuestionsForStudent(q.id)
          if (qs.length === 0) {
            toastError('Kuis ini belum memiliki butir soal.')
            return
          }
          const draft = readQuizDraft(profile.id, q.id)
          const validIds = new Set(qs.map((item) => item.id))
          const restoredAnswers: Record<string, number> = {}
          if (draft) {
            for (const [qid, ans] of Object.entries(draft.answers)) {
              if (validIds.has(qid) && typeof ans === 'number') {
                restoredAnswers[qid] = ans
              }
            }
          }
          const endsAt = draft ? draft.endsAt : Date.now() + q.duration_minutes * 60_000
          const remainingSeconds = Math.max(1, Math.ceil((endsAt - Date.now()) / 1000))
          const restoredCount = Object.keys(restoredAnswers).length

          autoSubmittedRef.current = false
          quizEndsAtRef.current = endsAt
          setTabSwitchCount(0)
          setStudentAnswers(restoredAnswers)
          setCurrentQuestionIdx(0)
          setActiveQuestions(seededShuffle(qs, `${profile.id}:${q.id}`))
          setSecondsLeft(remainingSeconds)
          try { window.sessionStorage.setItem(activeQuizKey, q.id) } catch { /* ignore */ }
          setActiveQuiz(q)
          if (restoredCount > 0) {
            toastSuccess(`Draf jawaban sebelumnya dipulihkan (${restoredCount} soal).`)
          }
          window.scrollTo({ top: 0, behavior: 'smooth' })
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
      const qs = await listQuizReviewForStudent(q.id)
      setReviewData({ quiz: q, attempt, questions: qs })
    } catch (err) {
      // Tetap buka modal skor meskipun pembahasan masih dikunci sebelum tenggat due_at
      const isLockedBeforeDue = Boolean(q.due_at && Date.now() <= new Date(q.due_at).getTime())
      if (isLockedBeforeDue) {
        setReviewData({ quiz: q, attempt, questions: [] })
      } else {
        toastError(err instanceof Error ? err.message : 'Gagal membuka pembahasan hasil kuis.')
      }
    } finally {
      setLoadingModal(false)
    }
  }

  const shuffledOptionsByQ = useMemo(() => {
    const map: Record<string, { opt: string; originalIndex: number }[]> = {}
    for (const item of activeQuestions) {
      map[item.id] = seededShuffle(
        item.options.map((opt, originalIndex) => ({ opt, originalIndex })),
        `${profile.id}:${item.id}`
      )
    }
    return map
  }, [activeQuestions, profile.id])

  const answeredCount = activeQuestions.filter(
    (q) => typeof studentAnswers[q.id] === 'number'
  ).length
  const unansweredCount = Math.max(0, activeQuestions.length - answeredCount)
  const isUnderTwoMinutes = secondsLeft > 0 && secondsLeft < 120
  const isCriticalTime = secondsLeft > 0 && secondsLeft <= 30

  return (
    <>
      {activeQuiz ? (
        /* Tampilan Halaman Penuh Mode Fokus Ujian (Menyatu & Melebar, Bukan Popup) */
        <section
          className="exam-focus-layout exam-focus-inline"
          style={{ width: '100%', maxWidth: 'none' }}
        >
          <PageHead
            title={activeQuiz.title}
            text={
              activeQuiz.description ||
              'Mode Fokus Ujian aktif — kerjakan seluruh soal dengan teliti sebelum waktu berakhir.'
            }
            action={
              <button
                type="button"
                className="danger"
                onClick={() =>
                  setConfirmState({
                    title: 'Keluar dari Mode Fokus Ujian?',
                    message:
                      'Draf jawaban yang sudah Anda pilih tetap tersimpan otomatis di perangkat ini dan akan dipulihkan saat kuis dibuka kembali. Tetap keluar dari Mode Fokus?',
                    confirmText: 'Tetap Keluar',
                    danger: true,
                    onConfirm: () => {
                      setConfirmState(null)
                      try { window.sessionStorage.removeItem(activeQuizKey) } catch { /* ignore */ }
                      setActiveQuiz(null)
                    },
                  })
                }
              >
                ← Keluar Ujian
              </button>
            }
          />

          {/* Bilah Status Mode Fokus & Penghitung Waktu */}
          <div
            className={`quiz-timer-bar ${isUnderTwoMinutes ? 'urgent-amber' : ''} ${
              isCriticalTime ? 'urgent-critical' : ''
            }`}
            style={{ width: '100%', marginBottom: '16px' }}
            role="status"
            aria-live="polite"
          >
            <div className="exam-timer-meta">
              <span className="exam-focus-badge">🔒 Mode Fokus Ujian</span>
              {tabSwitchCount > 0 && (
                <span className="kkm-badge warn" title="Jumlah perpindahan tab selama ujian berlangsung">
                  Pindah tab: {tabSwitchCount}x
                </span>
              )}
              <span>
                Terjawab:{' '}
                <b>
                  {answeredCount} / {activeQuestions.length}
                </b>
              </span>
            </div>
            <div className="exam-timer-clock">
              {isUnderTwoMinutes && (
                <span className="amber-warn-tag">⚠️ Sisa &lt; 2 Menit!</span>
              )}
              <b>⏱ {formatSeconds(secondsLeft)}</b>
            </div>
          </div>

          <div
            className="exam-focus-body"
            style={{ width: '100%', maxWidth: 'none', alignItems: 'start' }}
          >
            {/* Panel Peta Nomor Soal (Sisi kanan pada desktop, di atas pada ponsel) */}
            <aside
              className="exam-map-panel"
              aria-label="Peta nomor soal"
              style={{ position: 'sticky', top: '16px' }}
            >
              <div className="exam-map-head">
                <b>Peta Nomor Soal</b>
                <small>
                  {answeredCount} dijawab · {unansweredCount} belum
                </small>
              </div>

              <div className="quiz-nav-palette">
                {activeQuestions.map((q, idx) => {
                  const isAnswered = typeof studentAnswers[q.id] === 'number'
                  const isCurrent = currentQuestionIdx === idx
                  return (
                    <button
                      key={q.id}
                      type="button"
                      onClick={() => jumpToQuestion(idx)}
                      className={`quiz-num-btn ${isAnswered ? 'answered' : 'unanswered'} ${
                        isCurrent ? 'current' : ''
                      }`}
                      aria-label={`Soal nomor ${idx + 1}, ${
                        isAnswered ? 'sudah dijawab' : 'belum dijawab'
                      }`}
                      title={`Soal #${idx + 1} (${isAnswered ? 'Sudah dijawab' : 'Belum dijawab'})`}
                    >
                      {idx + 1}
                    </button>
                  )
                })}
              </div>

              <div className="exam-map-legend">
                <span>
                  <i className="legend-dot answered" /> Sudah dijawab ({answeredCount})
                </span>
                <span>
                  <i className="legend-dot unanswered" /> Belum dijawab ({unansweredCount})
                </span>
                <span>
                  <i className="legend-dot current" /> Posisi aktif
                </span>
              </div>

              <button
                type="button"
                className="primary full exam-map-submit"
                disabled={submittingQuiz}
                onClick={() => requestFinishStudentQuiz(false)}
              >
                {submittingQuiz ? 'Menghitung Nilai...' : 'Selesai & Kirim'}
              </button>
            </aside>

            {/* Kolom Daftar Soal Ujian Melebar */}
            <div className="exam-questions-col" style={{ width: '100%', minWidth: 0 }}>
              <div
                className="exam-questions-scroll"
                style={{ maxHeight: 'none', overflow: 'visible', paddingRight: 0 }}
              >
                {activeQuestions.map((q, idx) => {
                  const isAnswered = typeof studentAnswers[q.id] === 'number'
                  return (
                    <div
                      key={q.id}
                      ref={(el) => {
                        questionRefs.current[idx] = el
                      }}
                      onClick={() => setCurrentQuestionIdx(idx)}
                      className={`quiz-question-card ${
                        currentQuestionIdx === idx ? 'focused' : ''
                      }`}
                    >
                      <div className="quiz-q-head">
                        <span className="pill">
                          Soal {idx + 1} dari {activeQuestions.length}
                        </span>
                        {isAnswered ? (
                          <span className="status graded">Sudah Dijawab</span>
                        ) : (
                          <span className="status">Belum Dijawab</span>
                        )}
                      </div>
                      <p style={{ margin: '10px 0 12px', fontWeight: 700, lineHeight: 1.55 }}>
                        {q.question_text}
                      </p>
                      <div className="quiz-options-grid">
                        {(shuffledOptionsByQ[q.id] || q.options.map((opt, originalIndex) => ({ opt, originalIndex }))).map(({ opt, originalIndex }, displayIdx) => {
                          const checked = studentAnswers[q.id] === originalIndex
                          return (
                            <label
                              key={originalIndex}
                              className={`quiz-option-card ${checked ? 'selected' : ''}`}
                            >
                              <input
                                type="radio"
                                name={`ans_${q.id}`}
                                checked={checked}
                                onChange={() => {
                                  setCurrentQuestionIdx(idx)
                                  setStudentAnswers((prev) => ({ ...prev, [q.id]: originalIndex }))
                                }}
                              />
                              <span className="quiz-option-letter">{OPTION_LETTERS[displayIdx]}</span>
                              <span className="quiz-option-text">{opt}</span>
                            </label>
                          )
                        })}
                      </div>
                    </div>
                  )
                })}
              </div>

              <div className="exam-step-nav">
                <button
                  type="button"
                  disabled={currentQuestionIdx <= 0}
                  onClick={() => jumpToQuestion(currentQuestionIdx - 1)}
                >
                  ← Sebelumnya
                </button>
                <small className="mono-date">
                  Soal {currentQuestionIdx + 1} / {activeQuestions.length}
                </small>
                {currentQuestionIdx < activeQuestions.length - 1 ? (
                  <button
                    type="button"
                    onClick={() => jumpToQuestion(currentQuestionIdx + 1)}
                  >
                    Berikutnya →
                  </button>
                ) : (
                  <button
                    type="button"
                    className="primary"
                    disabled={submittingQuiz}
                    onClick={() => requestFinishStudentQuiz(false)}
                  >
                    {submittingQuiz ? 'Menghitung...' : 'Kirim Jawaban ✓'}
                  </button>
                )}
              </div>
            </div>
          </div>
        </section>
      ) : (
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
                <button
                  type="button"
                  className="primary"
                  onClick={() => {
                    setSelectedClassIds(classes.length === 1 ? [classes[0].id] : [])
                    setCreateOpen(true)
                  }}
                >
                  + Buat Kuis Baru
                </button>
              ) : undefined
            }
          />

          {error && <p className="notice error">{error}</p>}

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
                        {targetNames && (
                          <span className="pill" title={targetNames}>
                            {classes.length > 1 && q.class_ids.length >= classes.length
                              ? `Semua Kelas (${classes.length})`
                              : q.class_ids.length > 3
                                ? `${q.class_ids.length} Kelas`
                                : targetNames}
                          </span>
                        )}
                      </div>
                      <h3>{q.title}</h3>
                      {q.description && <p>{q.description}</p>}
                      <small>
                        {q.due_at ? `Batas waktu: ${date(q.due_at)}` : 'Tanpa batas tanggal'}
                        {isTeacher ? ` · ${quizAttemptsCount} santri sudah mengerjakan` : ''}
                      </small>
                    </div>

                    <div className="actions quiz-actions-row">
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

                <ClassSelector
                  label="Kelas Penerima"
                  classes={classes}
                  selectedIds={selectedClassIds}
                  onChange={setSelectedClassIds}
                />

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
            <QuizPreviewModal
              quiz={previewQuiz}
              questions={previewQuestions}
              loading={loadingModal}
              onClose={() => setPreviewQuiz(null)}
            />
          )}

          {/* Modal Hasil & Rekap Nilai Kuis (Guru) */}
          {resultsQuiz && (
            <QuizResultsModal
              quiz={resultsQuiz}
              attempts={resultsAttempts}
              questions={resultsQuestions}
              loading={loadingModal}
              classMap={classMap}
              onClose={() => setResultsQuiz(null)}
            />
          )}

          {/* Modal Hasil & Pembahasan Otomatis (Santri) */}
          {reviewData && (
            <StudentQuizReviewModal
              quiz={reviewData.quiz}
              attempt={reviewData.attempt}
              questions={reviewData.questions}
              onClose={() => setReviewData(null)}
            />
          )}

        </>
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
