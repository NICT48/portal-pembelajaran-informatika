import { useEffect, useMemo, useState } from 'react'
import type { Assignment, Profile, Submission } from '../lib/types'
import { listQuizAttempts, listQuizzes, type Quiz, type QuizAttempt } from '../lib/quizzes'
import { date } from '../lib/format'
import { Empty, PageHead } from '../components/UI'

type AgendaItem = {
  id: string
  kind: 'assignment' | 'quiz'
  title: string
  dueAt: string | null
  dueMs: number | null
  done: boolean
  meta: string
}

type AgendaFilter = 'all' | 'assignment' | 'quiz'

export default function AgendaPage({
  profile,
  assignments,
  submissions,
  onNavigate,
}: {
  profile: Profile
  assignments: Assignment[]
  submissions: Submission[]
  onNavigate: (page: string) => void
}) {
  const isTeacher = profile.role === 'teacher'
  const [filter, setFilter] = useState<AgendaFilter>('all')
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [attempts, setAttempts] = useState<QuizAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [now, setNow] = useState<number>(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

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
        setError(err instanceof Error ? err.message : 'Gagal memuat agenda tenggat kuis.')
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  const items = useMemo<AgendaItem[]>(() => {
    const submittedSet = new Set(
      submissions.filter((s) => s.student_id === profile.id).map((s) => s.assignment_id)
    )
    const attemptedSet = new Set(
      attempts.filter((a) => a.student_id === profile.id).map((a) => a.quiz_id)
    )

    const activeAssignments = assignments.filter((a) => a.status === 'active' || !a.status)
    const taskItems: AgendaItem[] = activeAssignments.map((a) => ({
      id: `task-${a.id}`,
      kind: 'assignment',
      title: a.title,
      dueAt: a.due_at || null,
      dueMs: a.due_at ? new Date(a.due_at).getTime() : null,
      done: !isTeacher && submittedSet.has(a.id),
      meta: isTeacher ? 'Tugas aktif' : submittedSet.has(a.id) ? 'Sudah dikumpulkan' : 'Belum dikumpulkan',
    }))

    const quizItems: AgendaItem[] = quizzes.map((q) => ({
      id: `quiz-${q.id}`,
      kind: 'quiz',
      title: q.title,
      dueAt: q.due_at || null,
      dueMs: q.due_at ? new Date(q.due_at).getTime() : null,
      done: !isTeacher && attemptedSet.has(q.id),
      meta: isTeacher
        ? `${q.duration_minutes} menit · KKM ${q.passing_score}`
        : attemptedSet.has(q.id)
          ? 'Sudah dikerjakan'
          : `${q.duration_minutes} menit · Belum dikerjakan`,
    }))

    return [...taskItems, ...quizItems]
      .filter((item) => (filter === 'all' ? true : item.kind === filter))
      .sort((a, b) => {
        if (a.dueMs === null && b.dueMs === null) return a.title.localeCompare(b.title, 'id')
        if (a.dueMs === null) return 1
        if (b.dueMs === null) return -1
        return a.dueMs - b.dueMs
      })
  }, [assignments, quizzes, submissions, attempts, profile.id, isTeacher, filter])

  const weekMs = 7 * 24 * 60 * 60 * 1000

  const groups = useMemo(() => {
    const overdue: AgendaItem[] = []
    const soon: AgendaItem[] = []
    const upcoming: AgendaItem[] = []
    const noDue: AgendaItem[] = []
    for (const item of items) {
      if (item.dueMs === null) {
        noDue.push(item)
      } else if (item.dueMs < now) {
        overdue.push(item)
      } else if (item.dueMs - now <= weekMs) {
        soon.push(item)
      } else {
        upcoming.push(item)
      }
    }
    return [
      { key: 'soon', title: '7 Hari Ke Depan', tone: 'warn', list: soon },
      { key: 'upcoming', title: 'Mendatang', tone: 'pass', list: upcoming },
      { key: 'overdue', title: 'Melewati Tenggat', tone: 'fail', list: overdue },
      { key: 'nodue', title: 'Tanpa Batas Tanggal', tone: 'neutral', list: noDue },
    ].filter((g) => g.list.length > 0)
  }, [items, now, weekMs])

  return (
    <>
      <PageHead
        title="Agenda Tenggat"
        text={
          isTeacher
            ? 'Jadwal gabungan seluruh tenggat tugas dan kuis dalam satu daftar.'
            : 'Seluruh tenggat tugas dan kuis kelas Anda dalam satu tempat agar belajar lebih teratur.'
        }
      />

      <div className="tabs" style={{ margin: '0 0 16px', maxWidth: '440px', gridTemplateColumns: 'repeat(3, minmax(0, 1fr))' }}>
        <button
          type="button"
          className={filter === 'all' ? 'active' : ''}
          onClick={() => setFilter('all')}
        >
          Semua ({assignments.filter((a) => a.status === 'active' || !a.status).length + quizzes.length})
        </button>
        <button
          type="button"
          className={filter === 'assignment' ? 'active' : ''}
          onClick={() => setFilter('assignment')}
        >
          Tugas ({assignments.filter((a) => a.status === 'active' || !a.status).length})
        </button>
        <button
          type="button"
          className={filter === 'quiz' ? 'active' : ''}
          onClick={() => setFilter('quiz')}
        >
          Kuis ({quizzes.length})
        </button>
      </div>

      {error && <p className="notice error">{error}</p>}

      {loading ? (
        <div className="skeleton-list" aria-label="Memuat jadwal tenggat">
          <div className="skeleton-row" />
          <div className="skeleton-row" />
          <div className="skeleton-row" />
        </div>
      ) : groups.length === 0 ? (
        <Empty text="Belum ada agenda tugas atau kuis untuk ditampilkan." />
      ) : (
        <div className="agenda-groups">
          {groups.map((g) => (
            <section className="agenda-group" key={g.key}>
              <h3 className="agenda-group-title">{g.title}</h3>
              <div className="agenda-list">
                {g.list.map((item) => (
                  <div className="agenda-row" key={item.id}>
                    <div className="agenda-row-main">
                      <div className="agenda-row-tags">
                        <span className="pill">
                          {item.kind === 'assignment' ? 'Tugas' : 'Kuis'}
                        </span>
                        {!isTeacher && (
                          <span className={`kkm-badge ${item.done ? 'pass' : 'warn'}`}>
                            {item.done ? 'Selesai' : 'Belum'}
                          </span>
                        )}
                      </div>
                      <b>{item.title}</b>
                      <small>
                        {item.dueAt ? `Tenggat: ${date(item.dueAt)}` : 'Tanpa tenggat'} · {item.meta}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="ghost"
                      onClick={() =>
                        onNavigate(
                          item.kind === 'assignment'
                            ? isTeacher
                              ? 'Tugas'
                              : 'Tugas Saya'
                            : 'Kuis'
                        )
                      }
                    >
                      Buka →
                    </button>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}
    </>
  )
}
