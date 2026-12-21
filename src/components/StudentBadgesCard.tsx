import { useMemo } from 'react'
import type { Assignment, Material, Submission } from '../lib/types'
import type { ReadingProgress } from '../lib/readingProgress'
import type { Quiz, QuizAttempt } from '../lib/quizzes'

type Achievement = {
  id: string
  icon: string
  title: string
  desc: string
  earned: boolean
}

export default function StudentBadgesCard({
  studentId,
  materials,
  readingProgress,
  assignments,
  submissions,
  quizzes,
  attempts,
}: {
  studentId: string
  materials: Material[]
  readingProgress: ReadingProgress[]
  assignments: Assignment[]
  submissions: Submission[]
  quizzes: Quiz[]
  attempts: QuizAttempt[]
}) {
  const badges = useMemo<Achievement[]>(() => {
    const completedMatIds = new Set(
      readingProgress.filter((rp) => rp.status === 'completed').map((rp) => rp.material_id)
    )

    // Kelompokkan materi berdasarkan bab
    const chapterMap = new Map<string, Material[]>()
    for (const m of materials) {
      const ch = (m.chapter || 'Materi Umum').trim()
      const list = chapterMap.get(ch) || []
      list.push(m)
      chapterMap.set(ch, list)
    }

    const sortedChapters = Array.from(chapterMap.entries()).sort(([a], [b]) => {
      const numA = a.match(/\d+/)
      const numB = b.match(/\d+/)
      if (numA && numB) {
        const diff = Number(numA[0]) - Number(numB[0])
        if (diff !== 0) return diff
      }
      return a.localeCompare(b, 'id', { numeric: true, sensitivity: 'base' })
    })

    const chapterBadges: Achievement[] = sortedChapters.map(([ch, list]) => {
      const done = list.filter((m) => completedMatIds.has(m.id)).length
      const total = list.length
      return {
        id: `ch-${ch}`,
        icon: done === total && total > 0 ? '🏅' : '📘',
        title: `Tuntas ${ch}`,
        desc: `${done}/${total} sub-bab selesai dibaca`,
        earned: total > 0 && done === total,
      }
    })

    // Lencana Rajin Membaca (>= 50% materi selesai)
    const totalDone = materials.filter((m) => completedMatIds.has(m.id)).length
    const halfEarned = materials.length > 0 && totalDone / materials.length >= 0.5

    // Lencana Disiplin Tugas (semua tugas aktif sudah dikumpulkan)
    const submittedIds = new Set(
      submissions.filter((s) => s.student_id === studentId).map((s) => s.assignment_id)
    )
    const tasksSubmitted = assignments.filter((a) => submittedIds.has(a.id)).length
    const allTasksEarned = assignments.length > 0 && tasksSubmitted === assignments.length

    // Lencana Lulus Semua Kuis (seluruh kuis kelas sudah dikerjakan & skor terbaik >= KKM)
    const myAttempts = attempts.filter((a) => a.student_id === studentId)
    const bestScoreByQuiz = new Map<string, number>()
    for (const a of myAttempts) {
      const prev = bestScoreByQuiz.get(a.quiz_id)
      if (prev === undefined || a.score > prev) bestScoreByQuiz.set(a.quiz_id, a.score)
    }
    const passedQuizCount = quizzes.filter((q) => {
      const best = bestScoreByQuiz.get(q.id)
      return best !== undefined && best >= q.passing_score
    }).length
    const allQuizPass = quizzes.length > 0 && passedQuizCount === quizzes.length

    return [
      {
        id: 'quiz-master',
        icon: allQuizPass ? '🏆' : '🎯',
        title: 'Lulus Semua Kuis',
        desc:
          quizzes.length === 0
            ? 'Belum ada kuis aktif'
            : allQuizPass
              ? `${passedQuizCount}/${quizzes.length} kuis di atas KKM`
              : `${passedQuizCount}/${quizzes.length} kuis lulus KKM`,
        earned: allQuizPass,
      },
      {
        id: 'task-discipline',
        icon: allTasksEarned ? '✅' : '📝',
        title: 'Disiplin Tugas',
        desc:
          assignments.length === 0
            ? 'Belum ada tugas aktif'
            : `${tasksSubmitted}/${assignments.length} tugas dikumpulkan`,
        earned: allTasksEarned,
      },
      {
        id: 'active-reader',
        icon: halfEarned ? '📚' : '📖',
        title: 'Rajin Membaca',
        desc:
          materials.length === 0
            ? 'Belum ada materi PDF'
            : `${totalDone}/${materials.length} materi selesai`,
        earned: halfEarned,
      },
      ...chapterBadges,
    ]
  }, [studentId, materials, readingProgress, assignments, submissions, quizzes, attempts])

  const earnedCount = badges.filter((b) => b.earned).length

  return (
    <section className="achievement-card">
      <div className="achievement-head">
        <div>
          <h3>Lencana Pencapaian</h3>
          <small>
            {earnedCount} dari {badges.length} lencana sudah diraih
          </small>
        </div>
        <span className="pill">{earnedCount} diraih</span>
      </div>
      <div className="badge-grid">
        {badges.map((b) => (
          <div key={b.id} className={`badge-tile ${b.earned ? 'earned' : 'locked'}`}>
            <span className="badge-tile-ico" aria-hidden="true">
              {b.icon}
            </span>
            <div>
              <b>{b.title}</b>
              <small>{b.desc}</small>
            </div>
          </div>
        ))}
      </div>
    </section>
  )
}
