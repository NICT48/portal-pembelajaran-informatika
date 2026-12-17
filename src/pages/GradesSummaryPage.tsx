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

type StatusFilter = 'all' | 'missing_all' | 'incomplete' | 'complete'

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
  const [statusFilter, setStatusFilter] = useState<StatusFilter>('all')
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

  const baseRows = useMemo<SummaryRow[]>(() => {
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

  const rows = useMemo(() => {
    return baseRows.filter((r) => {
      if (statusFilter === 'missing_all') {
        return r.submittedCount === 0 && r.quizAttemptCount === 0
      }
      if (statusFilter === 'incomplete') {
        return r.submittedCount === 0 || r.quizAttemptCount === 0
      }
      if (statusFilter === 'complete') {
        return r.submittedCount > 0 && r.quizAttemptCount > 0
      }
      return true
    })
  }, [baseRows, statusFilter])

  const stats = useMemo(() => {
    const scored = baseRows.map((r) => r.finalScore).filter((v): v is number => v !== null)
    const missingCount = baseRows.filter(
      (r) => r.submittedCount === 0 && r.quizAttemptCount === 0
    ).length
    if (scored.length === 0) {
      return { avg: null, highest: null, lowest: null, missingCount }
    }
    const sum = scored.reduce((acc, v) => acc + v, 0)
    return {
      avg: sum / scored.length,
      highest: Math.max(...scored),
      lowest: Math.min(...scored),
      missingCount,
    }
  }, [baseRows])

  const activeClassName = classFilter ? classMap.get(classFilter) || 'Kelas Terpilih' : 'Semua Kelas'
  const printDate = new Date().toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
  })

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
    <div className="grades-summary-page">
      <div className="print-only-header">
        <h1>Rekap Nilai Terpadu — {activeClassName}</h1>
        <p>
          Dicetak pada {printDate} · Total {rows.length} santri · {assignments.length} tugas ·{' '}
          {quizzes.length} kuis
        </p>
      </div>

      <div className="no-print">
        <PageHead
          title="Rekap Nilai Terpadu"
          text="Ringkasan nilai tugas dan kuis seluruh santri aktif per kelas, siap diunduh atau dicetak untuk rekap semester."
          action={
            rows.length > 0 ? (
              <div style={{ display: 'flex', gap: '8px', flexWrap: 'wrap' }}>
                <button type="button" className="ghost" onClick={() => window.print()}>
                  🖨️ Cetak / Simpan PDF
                </button>
                <button type="button" className="primary" onClick={handleExportCsv}>
                  📥 Unduh Rekap (.CSV)
                </button>
              </div>
            ) : undefined
          }
        />
      </div>

      <div className="stat-grid">
        <div className="stat">
          <b>{baseRows.length}</b>
          <span>Santri Aktif</span>
        </div>
        <div className="stat">
          <b>{stats.avg !== null ? stats.avg.toFixed(1) : '-'}</b>
          <span>Rata-rata Akhir</span>
        </div>
        <div className="stat">
          <b>
            {stats.highest !== null && stats.lowest !== null
              ? `${stats.highest.toFixed(0)} / ${stats.lowest.toFixed(0)}`
              : '-'}
          </b>
          <span>Tertinggi / Terendah</span>
        </div>
        <div className="stat">
          <b>{stats.missingCount}</b>
          <span>Belum Ada Nilai</span>
        </div>
      </div>

      <div className="filters no-print">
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
        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as StatusFilter)}
        >
          <option value="all">Semua status</option>
          <option value="missing_all">Belum mengerjakan apa pun</option>
          <option value="incomplete">Belum lengkap (tugas/kuis kosong)</option>
          <option value="complete">Lengkap (ada tugas & kuis)</option>
        </select>
      </div>

      {error && <p className="notice error">{error}</p>}

      {loading ? (
        <p style={{ color: 'var(--text-muted)' }}>Memuat data nilai kuis...</p>
      ) : rows.length === 0 ? (
        <Empty text="Tidak ada santri yang cocok dengan filter ini." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>No</th>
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
              {rows.map((r, idx) => (
                <tr key={r.student.id}>
                  <td>{idx + 1}</td>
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
    </div>
  )
}
