import { useEffect, useMemo, useState } from 'react'
import type { Assignment, Material, Profile, Submission } from '../lib/types'
import type { ReadingProgress } from '../lib/readingProgress'
import StudentBadgesCard from '../components/StudentBadgesCard'
import { listQuizAttempts, listQuizzes, type Quiz, type QuizAttempt } from '../lib/quizzes'
import { date } from '../lib/format'
import { computeWeightedFinalScore, loadGradeWeights } from '../lib/gradeWeights'
import { Empty, PageHead } from '../components/UI'

export default function MyGradesPage({
  profile,
  materials,
  readingProgress,
  assignments,
  submissions,
}: {
  profile: Profile
  materials: Material[]
  readingProgress: ReadingProgress[]
  assignments: Assignment[]
  submissions: Submission[]
}) {
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [attempts, setAttempts] = useState<QuizAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function load() {
      setLoading(true)
      setError('')
      try {
        const [qList, aList] = await Promise.all([listQuizzes(), listQuizAttempts()])
        if (cancelled) return
        setQuizzes(qList)
        setAttempts(aList)
      } catch (err) {
        if (cancelled) return
        setError(err instanceof Error ? err.message : 'Gagal memuat data nilai kuis.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const weights = useMemo(() => loadGradeWeights(), [])

  const visibleAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active' || !a.status),
    [assignments]
  )

  const mySubsMap = useMemo(() => {
    const m = new Map<string, Submission>()
    for (const s of submissions) {
      if (s.student_id === profile.id) m.set(s.assignment_id, s)
    }
    return m
  }, [submissions, profile.id])

  const myAttempts = useMemo(
    () => attempts.filter((a) => a.student_id === profile.id),
    [attempts, profile.id]
  )

  const quizMap = useMemo(() => {
    const m = new Map<string, Quiz>()
    for (const q of quizzes) m.set(q.id, q)
    return m
  }, [quizzes])

  const taskStats = useMemo(() => {
    const activeSubs = visibleAssignments
      .map((a) => mySubsMap.get(a.id))
      .filter((s): s is Submission => Boolean(s))
    const submittedCount = activeSubs.length
    const gradedScores = activeSubs
      .filter((s) => typeof s.score === 'number')
      .map((s) => Number(s.score))
    const avg =
      gradedScores.length > 0
        ? gradedScores.reduce((a, b) => a + b, 0) / gradedScores.length
        : null
    return { submittedCount, gradedCount: gradedScores.length, avg }
  }, [mySubsMap, visibleAssignments])

  const quizAvg = useMemo(() => {
    if (myAttempts.length === 0) return null
    return myAttempts.reduce((sum, a) => sum + Number(a.score || 0), 0) / myAttempts.length
  }, [myAttempts])

  const finalScore = useMemo(
    () => computeWeightedFinalScore(taskStats.avg, quizAvg, weights),
    [taskStats.avg, quizAvg, weights]
  )

  return (
    <>
      <PageHead
        title="Nilai Saya"
        text="Ringkasan progres pengumpulan tugas, skor kuis, dan rata-rata nilai Anda."
      />

      <div className="stat-grid">
        <div className="stat">
          <b>
            {taskStats.submittedCount} / {visibleAssignments.length}
          </b>
          <span>Tugas Dikumpulkan</span>
        </div>
        <div className="stat">
          <b>{taskStats.avg !== null ? taskStats.avg.toFixed(1) : '-'}</b>
          <span>Rata-rata Tugas</span>
        </div>
        <div className="stat">
          <b>{quizAvg !== null ? quizAvg.toFixed(1) : '-'}</b>
          <span>Rata-rata Kuis</span>
        </div>
        <div className="stat">
          <b>{finalScore !== null ? finalScore.toFixed(1) : '-'}</b>
          <span>Nilai Akhir ({weights.task}% Tugas / {weights.quiz}% Kuis)</span>
        </div>
      </div>

      {error && <p className="notice error">{error}</p>}

      <StudentBadgesCard
        studentId={profile.id}
        materials={materials}
        readingProgress={readingProgress}
        assignments={visibleAssignments}
        submissions={submissions}
        quizzes={quizzes}
        attempts={attempts}
      />

      <h3 style={{ margin: '20px 0 10px', fontSize: '15px' }}>Daftar Tugas</h3>
      {visibleAssignments.length === 0 ? (
        <Empty text="Belum ada tugas untuk kelas Anda." />
      ) : (
        <div className="table-wrap" style={{ marginBottom: '20px' }}>
          <table>
            <thead>
              <tr>
                <th>Judul Tugas</th>
                <th>Tenggat</th>
                <th>Status</th>
                <th>Nilai</th>
              </tr>
            </thead>
            <tbody>
              {visibleAssignments.map((a) => {
                const sub = mySubsMap.get(a.id)
                const hasScore = sub && typeof sub.score === 'number'
                return (
                  <tr key={a.id}>
                    <td>
                      <b>{a.title}</b>
                    </td>
                    <td>{a.due_at ? date(a.due_at) : '-'}</td>
                    <td>
                      {sub ? (
                        <span className="kkm-badge pass">
                          {hasScore ? 'Sudah Dinilai' : 'Menunggu Nilai'}
                        </span>
                      ) : (
                        <span className="kkm-badge warn">Belum Mengumpulkan</span>
                      )}
                    </td>
                    <td>
                      <b>{hasScore ? Number(sub.score).toFixed(0) : '-'}</b>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      <h3 style={{ margin: '20px 0 10px', fontSize: '15px' }}>Riwayat Skor Kuis</h3>
      {loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Memuat data kuis...</p>
      ) : myAttempts.length === 0 ? (
        <Empty text="Belum ada kuis yang Anda kerjakan." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Judul Kuis</th>
                <th>Skor</th>
                <th>Waktu Kirim</th>
              </tr>
            </thead>
            <tbody>
              {myAttempts.map((at) => (
                <tr key={at.id}>
                  <td>
                    <b>{quizMap.get(at.quiz_id)?.title || 'Kuis'}</b>
                  </td>
                  <td>
                    <b>{Number(at.score || 0).toFixed(0)}</b>
                  </td>
                  <td>{date(at.submitted_at)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
