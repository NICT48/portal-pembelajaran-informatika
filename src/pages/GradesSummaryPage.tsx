import { useEffect, useMemo, useState } from 'react'
import type { Assignment, ClassRoom, Profile, Submission } from '../lib/types'
import { listQuizAttempts, listQuizzes, type Quiz, type QuizAttempt } from '../lib/quizzes'
import { downloadCsvFile } from '../lib/format'
import {
  computeWeightedFinalScore,
  loadGradeWeights,
  normalizeGradeWeights,
  saveGradeWeights,
  type GradeWeights,
} from '../lib/gradeWeights'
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

type StatusFilter = 'all' | 'missing_all' | 'incomplete' | 'complete' | 'below_kkm'
type SortKey = 'name' | 'task_count' | 'task_avg' | 'quiz_count' | 'quiz_avg' | 'final'
type SortDir = 'asc' | 'desc'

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
  const [kkm, setKkm] = useState<number>(75)
  const [weights, setWeights] = useState<GradeWeights>(() => loadGradeWeights())
  const [sortKey, setSortKey] = useState<SortKey>('name')
  const [sortDir, setSortDir] = useState<SortDir>('asc')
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

  function handleSort(key: SortKey) {
    if (sortKey === key) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDir(key === 'name' ? 'asc' : 'desc')
    }
  }

  function sortIndicator(key: SortKey) {
    if (sortKey !== key) return ''
    return sortDir === 'asc' ? ' ▲' : ' ▼'
  }

  function updateTaskWeight(nextTask: number) {
    setWeights(saveGradeWeights(normalizeGradeWeights(nextTask)))
  }

  const activeAssignments = useMemo(
    () => assignments.filter((a) => a.status === 'active' || !a.status),
    [assignments]
  )

  const activeAssignmentIds = useMemo(
    () => new Set(activeAssignments.map((a) => a.id)),
    [activeAssignments]
  )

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
        const studentSubs = submissions.filter(
          (sub) => sub.student_id === student.id && activeAssignmentIds.has(sub.assignment_id)
        )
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

        const finalScore = computeWeightedFinalScore(taskAvg, quizAvg, weights)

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
  }, [students, submissions, attempts, classFilter, search, classMap, activeAssignmentIds, weights])

  const rows = useMemo(() => {
    const filtered = baseRows.filter((r) => {
      if (statusFilter === 'missing_all') {
        return r.submittedCount === 0 && r.quizAttemptCount === 0
      }
      if (statusFilter === 'incomplete') {
        return r.submittedCount === 0 || r.quizAttemptCount === 0
      }
      if (statusFilter === 'complete') {
        return r.submittedCount > 0 && r.quizAttemptCount > 0
      }
      if (statusFilter === 'below_kkm') {
        return r.finalScore !== null && r.finalScore < kkm
      }
      return true
    })

    const sorted = [...filtered].sort((a, b) => {
      const mul = sortDir === 'asc' ? 1 : -1
      if (sortKey === 'name') {
        return a.student.full_name.localeCompare(b.student.full_name, 'id') * mul
      }
      const getVal = (row: SummaryRow): number | null => {
        switch (sortKey) {
          case 'task_count':
            return row.submittedCount
          case 'task_avg':
            return row.taskAvg
          case 'quiz_count':
            return row.quizAttemptCount
          case 'quiz_avg':
            return row.quizAvg
          case 'final':
            return row.finalScore
        }
      }
      const va = getVal(a)
      const vb = getVal(b)
      if (va === null && vb === null) return 0
      if (va === null) return 1
      if (vb === null) return -1
      return (va - vb) * mul
    })

    return sorted
  }, [baseRows, statusFilter, kkm, sortKey, sortDir])

  const stats = useMemo(() => {
    const scored = baseRows.map((r) => r.finalScore).filter((v): v is number => v !== null)
    const missingCount = baseRows.filter(
      (r) => r.submittedCount === 0 && r.quizAttemptCount === 0
    ).length
    const belowKkmCount = scored.filter((v) => v < kkm).length
    if (scored.length === 0) {
      return { avg: null, highest: null, lowest: null, missingCount, belowKkmCount: 0 }
    }
    const sum = scored.reduce((acc, v) => acc + v, 0)
    return {
      avg: sum / scored.length,
      highest: Math.max(...scored),
      lowest: Math.min(...scored),
      missingCount,
      belowKkmCount,
    }
  }, [baseRows, kkm])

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
      `Nilai Akhir (${weights.task}% Tugas / ${weights.quiz}% Kuis)`,
      `Status (KKM ${kkm})`,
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
      r.finalScore === null ? 'Belum Ada Nilai' : r.finalScore >= kkm ? 'Tuntas' : 'Perlu Remedial',
    ])
    const dateStamp = new Date().toISOString().slice(0, 10)
    const classSlug = classFilter
      ? (classMap.get(classFilter) || 'kelas').toLowerCase().replace(/[^a-z0-9]+/g, '-')
      : 'semua-kelas'
    downloadCsvFile(`rekap-nilai-terpadu-${classSlug}-${dateStamp}.csv`, headers, csvRows)
  }

  function renderScoreBadge(score: number | null) {
    if (score === null) return '-'
    const pass = score >= kkm
    return (
      <span className={`kkm-badge ${pass ? 'pass' : 'fail'}`}>
        {score.toFixed(1)}
      </span>
    )
  }

  return (
    <div className="grades-summary-page">
      <div className="print-only-header">
        <h1>Rekap Nilai Terpadu — {activeClassName}</h1>
        <p>
          Dicetak pada {printDate} · KKM {kkm} · Bobot {weights.task}% Tugas / {weights.quiz}% Kuis · Total {rows.length} santri · {activeAssignments.length}{' '}
          tugas aktif · {quizzes.length} kuis
        </p>
      </div>

      <div className="no-print">
        <PageHead
          title="Rekap Nilai Terpadu"
          text="Ringkasan nilai tugas dan kuis seluruh santri aktif per kelas, klik judul kolom untuk mengurutkan."
          action={
            rows.length > 0 ? (
              <div className="grades-head-actions">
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
          <b>
            {stats.belowKkmCount} / {stats.missingCount}
          </b>
          <span>Di Bawah KKM / Kosong</span>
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
          <option value="below_kkm">Di bawah KKM ({kkm})</option>
          <option value="missing_all">Belum mengerjakan apa pun</option>
          <option value="incomplete">Belum lengkap (tugas/kuis kosong)</option>
          <option value="complete">Lengkap (ada tugas & kuis)</option>
        </select>
        <label className="kkm-input-wrap" title="Batas ketuntasan (KKM)">
          <span>KKM</span>
          <input
            type="number"
            min={0}
            max={100}
            value={kkm}
            onChange={(e) => setKkm(Math.min(100, Math.max(0, Number(e.target.value) || 0)))}
          />
        </label>
        <label
          className="kkm-input-wrap"
          title={`Bobot Nilai Akhir: ${weights.task}% Tugas + ${weights.quiz}% Kuis (tersimpan otomatis di perangkat ini)`}
        >
          <span>Tugas %</span>
          <input
            type="number"
            min={0}
            max={100}
            step={5}
            value={weights.task}
            onChange={(e) => updateTaskWeight(Number(e.target.value))}
          />
        </label>
        <span
          style={{
            fontSize: '12px',
            color: 'var(--text-muted)',
            alignSelf: 'center',
            whiteSpace: 'nowrap',
          }}
          title="Otomatis menyesuaikan 100% dikurangi bobot Tugas"
        >
          Kuis {weights.quiz}%
        </span>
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
                <th>
                  <button type="button" className="sort-th-btn" onClick={() => handleSort('name')}>
                    Nama Santri{sortIndicator('name')}
                  </button>
                </th>
                <th>Kelas</th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSort('task_count')}
                  >
                    Tugas{sortIndicator('task_count')}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSort('task_avg')}
                  >
                    Rata-rata Tugas{sortIndicator('task_avg')}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSort('quiz_count')}
                  >
                    Kuis{sortIndicator('quiz_count')}
                  </button>
                </th>
                <th>
                  <button
                    type="button"
                    className="sort-th-btn"
                    onClick={() => handleSort('quiz_avg')}
                  >
                    Rata-rata Kuis{sortIndicator('quiz_avg')}
                  </button>
                </th>
                <th>
                  <button type="button" className="sort-th-btn" onClick={() => handleSort('final')}>
                    Nilai Akhir ({weights.task}/{weights.quiz}){sortIndicator('final')}
                  </button>
                </th>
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
                  <td>{renderScoreBadge(r.taskAvg)}</td>
                  <td>{r.quizAttemptCount}</td>
                  <td>{renderScoreBadge(r.quizAvg)}</td>
                  <td>{renderScoreBadge(r.finalScore)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  )
}
