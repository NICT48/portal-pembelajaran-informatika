import { useEffect, useMemo, useState } from 'react'
import type { Assignment, ClassRoom, Profile, Submission } from '../lib/types'
import { listQuizAttempts, listQuizzes, type Quiz, type QuizAttempt } from '../lib/quizzes'
import { downloadCsvFile } from '../lib/format'
import { Empty, PageHead } from '../components/UI'

type SummaryRow = {
  student: Profile
  className: string
  submittedCount: number
  gradedTaskCount: number
  taskAvg: number | null
  quizAttemptCount: number
  quizAvg: number | null
  finalScore: number | null
}

export default function GradesSummaryPage({
  students,
  classes,
  assignments,
  submissions,
}: {
  students: Profile[]
  classes: ClassRoom[]
  assignments: Assignment[]
  submissions: Submission[]
}) {
  const [classFilter, setClassFilter] = useState('')
  const [search, setSearch] = useState('')
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [attempts, setAttempts] = useState<QuizAttempt[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    async function loadQuizData() {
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
    void loadQuizData()
    return () => {
      cancelled = true
    }
  }, [])

  const classMap = useMemo(() => {
    const m = new Map<string, string>()
    for (const c of classes) m.set(c.id, c.name)
    return m
  }, [classes])

  const rows = useMemo<SummaryRow[]>(() => {
    const kw = search.trim().toLowerCase()
    return students
      .filter((s) => s.status === 'active')
      .filter((s) => {
        if (classFilter && s.class_id !== classFilter) return false
        if (kw) {
          const hay = `${s.full_name} ${s.email}`.toLowerCase()
          if (!hay.includes(kw)) return false
        }
        return true
      })
      .map((student) => {
        const studentSubs = submissions.filter((sub) => sub.student_id === student.id)
        const gradedSubs = studentSubs.filter((sub) => typeof sub.score === 'number')
        const taskAvg =
          gradedSubs.length > 0
            ? gradedSubs.reduce((sum, sub) => sum + Number(sub.score || 0), 0) / gradedSubs.length
            : null

        const studentAttempts = attempts.filter((a) => a.student_id === student.id)
        const quizAvg =
          studentAttempts.length > 0
            ? studentAttempts.reduce((sum, a) => sum + Number(a.score || 0), 0) /
              studentAttempts.length
            : null

        const parts = [taskAvg, quizAvg].filter((v): v is number => v !== null)
        const finalScore =
          parts.length > 0 ? parts.reduce((sum, v) => sum + v, 0) / parts.length : null

        return {
          student,
          className: student.class_id ? classMap.get(student.class_id) || '-' : '-',
          submittedCount: studentSubs.length,
          gradedTaskCount: gradedSubs.length,
          taskAvg,
          quizAttemptCount: studentAttempts.length,
          quizAvg,
          finalScore,
        }
      })
  }, [students, submissions, attempts, classFilter, search, classMap])

  const classAverage = useMemo(() => {
    const scored = rows.map((r) => r.finalScore).filter((v): v is number => v !== null)
    if (scored.length === 0) return null
    return scored.reduce((sum, v) => sum + v, 0) / scored.length
  }, [rows])

  function handleExportCsv() {
    if (rows.length === 0) return
    const headers = [
      'No',
      'Nama Santri',
      'Email',
      'Kelas',
      'Tugas Dikumpulkan',
      'Tugas Dinilai',
      'Rata-rata Tugas',
      'Kuis Dikerjakan',
      'Rata-rata Kuis',
      'Nilai Akhir Gabungan',
    ]
    const csvRows = rows.map((r, idx) => [
      idx + 1,
      r.student.full_name,
      r.student.email,
      r.className,
      r.submittedCount,
      r.gradedTaskCount,
      r.taskAvg !== null ? r.taskAvg.toFixed(1) : '',
      r.quizAttemptCount,
      r.quizAvg !== null ? r.quizAvg.toFixed(1) : '',
      r.finalScore !== null ? r.finalScore.toFixed(1) : '',
    ])
    const dateStamp = new Date().toISOString().slice(0, 10)
    const classSlug = classFilter
      ? (classMap.get(classFilter) || 'kelas').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      : 'semua-kelas'
    downloadCsvFile(`rekap-nilai-terpadu-${classSlug}-${dateStamp}.csv`, headers, csvRows)
  }

  return (
    <>
      <PageHead
        title="Rekap Nilai Terpadu"
        text="Ringkasan nilai tugas dan kuis seluruh santri aktif per kelas, siap diunduh untuk rekap semester."
        action={
          rows.length > 0 ? (
            <button type="button" className="primary" onClick={handleExportCsv}>
              📥 Unduh Rekap (.CSV)
            </button>
          ) : undefined
        }
      />

      <div className="stat-grid">
        <div className="stat">
          <b>{rows.length}</b>
          <span>Santri Aktif</span>
        </div>
        <div className="stat">
          <b>{assignments.length}</b>
          <span>Total Tugas</span>
        </div>
        <div className="stat">
          <b>{quizzes.length}</b>
          <span>Total Kuis</span>
        </div>
        <div className="stat">
          <b>{classAverage !== null ? classAverage.toFixed(1) : '-'}</b>
          <span>Rata-rata Nilai Akhir</span>
        </div>
      </div>

      <div className="filters">
        <input
          placeholder="Cari nama atau email santri..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
        />
        <select value={classFilter} onChange={(e) => setClassFilter(e.target.value)}>
          <option value="">Semua kelas</option>
          {classes.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            padding: '0 12px',
            borderRadius: '10px',
            border: '1px solid var(--border)',
            background: 'var(--surface-soft)',
            fontSize: '12.5px',
            color: 'var(--text-muted)',
          }}
        >
          Menampilkan {rows.length} santri
        </div>
      </div>

      {error && <p className="notice error">{error}</p>}

      {loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Memuat data nilai kuis...</p>
      ) : rows.length === 0 ? (
        <Empty text="Belum ada santri aktif pada filter ini." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama Santri</th>
                <th>Kelas</th>
                <th>Tugas</th>
                <th>Rata-rata Tugas</th>
                <th>Kuis</th>
                <th>Rata-rata Kuis</th>
                <th>Nilai Akhir</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.student.id}>
                  <td>
                    <b>{r.student.full_name}</b>
                  </td>
                  <td>{r.className}</td>
                  <td>
                    {r.submittedCount} ({r.gradedTaskCount} dinilai)
                  </td>
                  <td>{r.taskAvg !== null ? r.taskAvg.toFixed(1) : '-'}</td>
                  <td>{r.quizAttemptCount}</td>
                  <td>{r.quizAvg !== null ? r.quizAvg.toFixed(1) : '-'}</td>
                  <td>
                    <b>{r.finalScore !== null ? r.finalScore.toFixed(1) : '-'}</b>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
