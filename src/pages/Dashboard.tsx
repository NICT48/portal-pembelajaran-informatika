import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Assignment, ClassRoom, Material, Profile, Submission } from '../lib/types'
import { getTeacherReadingSummary, type ReadingProgress, type TeacherReadingSummary } from '../lib/readingProgress'
import {
  createAnnouncement,
  deleteAnnouncement,
  getClassLeaderboard,
  listAnnouncements,
  togglePinAnnouncement,
  type Announcement,
  type ClassLeaderboardRow,
} from '../lib/announcements'
import { listQuizAttempts, listQuizzes, type Quiz, type QuizAttempt } from '../lib/quizzes'
import { date, toTimestamp } from '../lib/format'
import { Field, Modal } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'

import {
  formatRemainingDeadline,
  getErrorMessage,
  type SubmissionWithDue,
} from './dashboard/dashboardHelpers'
import AnnouncementBoard from './dashboard/AnnouncementBoard'

export default function Dashboard({
  profile,
  classes,
  materials,
  assignments,
  submissions,
  readingProgress = [],
  setPage,
}: {
  profile: Profile
  classes: ClassRoom[]
  materials: Material[]
  assignments: Assignment[]
  submissions: Submission[]
  readingProgress?: ReadingProgress[]
  setPage: (p: string) => void
}) {
  const { toastSuccess, toastError } = useToast()
  const teacher = profile.role === 'teacher'
  const [announcements, setAnnouncements] = useState<Announcement[]>([])
  const [loadingAnn, setLoadingAnn] = useState(true)
  const [annModal, setAnnModal] = useState(false)
  const [savingAnn, setSavingAnn] = useState(false)
  const [leaderboard, setLeaderboard] = useState<ClassLeaderboardRow[]>([])
  const [quizzes, setQuizzes] = useState<Quiz[]>([])
  const [quizAttempts, setQuizAttempts] = useState<QuizAttempt[]>([])
  const [readingSummary, setReadingSummary] = useState<TeacherReadingSummary[]>([])
  const [loadingReadingSummary, setLoadingReadingSummary] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<Announcement | null>(null)
  const [nowTs, setNowTs] = useState<number>(() => Date.now())

  useEffect(() => {
    const timer = window.setInterval(() => setNowTs(Date.now()), 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const loadAnnouncements = useCallback(async () => {
    setLoadingAnn(true)
    try {
      const rows = await listAnnouncements()
      setAnnouncements(rows)
    } catch {
      // Abaikan diam-diam jika tabel announcements belum dibuat di SQL
    } finally {
      setLoadingAnn(false)
    }
  }, [])

  useEffect(() => {
    loadAnnouncements()
  }, [loadAnnouncements])

  useEffect(() => {
    if (!teacher) return
    let cancelled = false
    setLoadingReadingSummary(true)
    getTeacherReadingSummary()
      .then((rows) => {
        if (!cancelled) setReadingSummary(rows)
      })
      .catch(() => {})
      .finally(() => {
        if (!cancelled) setLoadingReadingSummary(false)
      })
    return () => {
      cancelled = true
    }
  }, [teacher])

  useEffect(() => {
    if (teacher) return
    let cancelled = false
    getClassLeaderboard()
      .then((rows) => {
        if (!cancelled) setLeaderboard(rows)
      })
      .catch(() => {})
    Promise.all([listQuizzes(), listQuizAttempts()])
      .then(([qList, aList]) => {
        if (!cancelled) {
          setQuizzes(qList)
          setQuizAttempts(aList)
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [teacher])

  async function handleSaveAnnouncement(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (savingAnn) return
    setSavingAnn(true)
    try {
      const f = new FormData(e.currentTarget)
      const title = String(f.get('title') || '').trim()
      const content = String(f.get('content') || '').trim()
      const rawClass = String(f.get('class_id') || '')
      const pinned = f.get('pinned') === 'on'

      await createAnnouncement({
        title,
        content,
        class_id: rawClass || null,
        pinned,
        created_by: profile.id,
      })
      setAnnModal(false)
      toastSuccess('Pengumuman berhasil diterbitkan.')
      await loadAnnouncements()
    } catch (err) {
      toastError(
        getErrorMessage(
          err,
          'Gagal menerbitkan pengumuman. Pastikan skrip SQL Tahap 5 sudah dijalankan.'
        )
      )
    } finally {
      setSavingAnn(false)
    }
  }

  async function handleTogglePin(ann: Announcement) {
    try {
      await togglePinAnnouncement(ann.id, !ann.pinned)
      toastSuccess(!ann.pinned ? 'Pengumuman disematkan di atas.' : 'Sematan pengumuman dilepas.')
      await loadAnnouncements()
    } catch (err) {
      toastError(getErrorMessage(err, 'Gagal mengubah status sematan.'))
    }
  }

  async function confirmDeleteAnnouncement() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      await deleteAnnouncement(target.id)
      toastSuccess('Pengumuman dihapus.')
      await loadAnnouncements()
    } catch (err) {
      toastError(getErrorMessage(err, 'Gagal menghapus pengumuman.'))
    }
  }

  const pending = submissions.filter((s) => s.status !== 'graded').length
  const unsubmitted = assignments.filter(
    (a) => (a.status === 'active' || !a.status) && !submissions.some((s) => s.assignment_id === a.id)
  ).length

  // Antrean Prioritas Guru: 3 pengumpulan santri terbaru yang belum dinilai
  const recentUngradedSubmissions = useMemo(() => {
    if (!teacher) return []
    return submissions
      .filter((s) => s.status !== 'graded')
      .map((s) => ({ sub: s, ts: toTimestamp(s.submitted_at) }))
      .sort((a, b) => b.ts - a.ts)
      .slice(0, 3)
      .map((entry) => entry.sub)
  }, [teacher, submissions])

  // Ringkasan progres baca materi per kelas untuk Guru (dari view material_reading_summary)
  const classReadingProgress = useMemo(() => {
    if (!teacher || readingSummary.length === 0) return []
    const byClass = new Map<
      string,
      {
        classId: string
        className: string
        completedTotal: number
        readingTotal: number
        targetTotal: number
        materialIds: Set<string>
      }
    >()
    for (const row of readingSummary) {
      const existing = byClass.get(row.class_id)
      if (existing) {
        existing.completedTotal += row.completed_students
        existing.readingTotal += row.reading_students
        existing.targetTotal += row.target_students
        existing.materialIds.add(row.material_id)
      } else {
        byClass.set(row.class_id, {
          classId: row.class_id,
          className: row.class_name || 'Kelas',
          completedTotal: row.completed_students,
          readingTotal: row.reading_students,
          targetTotal: row.target_students,
          materialIds: new Set([row.material_id]),
        })
      }
    }
    return Array.from(byClass.values())
      .map((item) => {
        const pct =
          item.targetTotal > 0 ? Math.round((item.completedTotal / item.targetTotal) * 100) : 0
        return {
          classId: item.classId,
          className: item.className,
          materialsCount: item.materialIds.size,
          completedTotal: item.completedTotal,
          readingTotal: item.readingTotal,
          targetTotal: item.targetTotal,
          pct,
        }
      })
      .sort((a, b) => a.className.localeCompare(b.className, 'id', { numeric: true }))
  }, [teacher, readingSummary])

  // Antrean Prioritas Santri: 3 tenggat terdekat gabungan Tugas & Kuis yang belum selesai
  const upcomingDeadlines = useMemo(() => {
    if (teacher) return []
    const submittedIds = new Set(
      submissions.filter((s) => s.student_id === profile.id).map((s) => s.assignment_id)
    )
    const attemptedIds = new Set(
      quizAttempts.filter((a) => a.student_id === profile.id).map((a) => a.quiz_id)
    )

    const taskItems = assignments
      .filter((a) => (a.status === 'active' || !a.status) && !submittedIds.has(a.id))
      .map((a) => ({
        id: `task-${a.id}`,
        kind: 'assignment' as const,
        title: a.title,
        dueAt: a.due_at || null,
        dueMs: a.due_at ? toTimestamp(a.due_at) || null : null,
        subtitle: a.description
          ? a.description.length > 90
            ? `${a.description.slice(0, 90)}...`
            : a.description
          : 'Tugas belum dikumpulkan',
      }))

    const quizItems = quizzes
      .filter((q) => !attemptedIds.has(q.id))
      .map((q) => ({
        id: `quiz-${q.id}`,
        kind: 'quiz' as const,
        title: q.title,
        dueAt: q.due_at || null,
        dueMs: q.due_at ? toTimestamp(q.due_at) || null : null,
        subtitle: `${q.duration_minutes} menit · KKM ${q.passing_score} · Belum dikerjakan`,
      }))

    return [...taskItems, ...quizItems]
      .sort((a, b) => {
        const rank = (ms: number | null) => {
          if (ms === null) return 1
          return ms >= nowTs ? 0 : 2
        }
        const ra = rank(a.dueMs)
        const rb = rank(b.dueMs)
        if (ra !== rb) return ra - rb
        if (a.dueMs === null && b.dueMs === null) return a.title.localeCompare(b.title, 'id')
        if (a.dueMs === null || b.dueMs === null) return 0
        // Item mendatang diurutkan dari yang paling dekat; item terlewat dari yang terbaru
        return ra === 0 ? a.dueMs - b.dueMs : b.dueMs - a.dueMs
      })
      .slice(0, 3)
  }, [teacher, assignments, submissions, quizzes, quizAttempts, profile.id, nowTs])

  const stats = teacher
    ? [
        [classes.length, 'Kelas aktif'],
        [materials.length, 'Materi'],
        [assignments.length, 'Tugas'],
        [pending, 'Belum dinilai'],
      ]
    : [
        [materials.length, 'Materi'],
        [assignments.length, 'Tugas aktif'],
        [unsubmitted, 'Belum dikumpulkan'],
        [submissions.filter((s) => s.status === 'graded').length, 'Sudah dinilai'],
      ]

  const studentReport = useMemo(() => {
    if (teacher) return null
    const materialIds = new Set(materials.map((m) => m.id))
    const completedMaterials = readingProgress.filter(
      (p) => p.status === 'completed' && materialIds.has(p.material_id)
    ).length
    const readingPercent =
      materials.length > 0 ? Math.round((completedMaterials / materials.length) * 100) : 0

    const typedSubs = submissions as SubmissionWithDue[]
    let onTimeCount = 0
    let lateCount = 0
    const gradedScores: number[] = []

    for (const s of typedSubs) {
      const dueStr = s.assignments?.due_at
      const isLate =
        s.is_late === true ||
        (dueStr ? toTimestamp(s.submitted_at) > toTimestamp(dueStr) : false)
      if (isLate) lateCount += 1
      else onTimeCount += 1

      if (s.status === 'graded' && typeof s.score === 'number') {
        gradedScores.push(s.score)
      }
    }

    const avgScore =
      gradedScores.length > 0
        ? (gradedScores.reduce((acc, v) => acc + v, 0) / gradedScores.length).toFixed(1)
        : '-'

    return {
      completedMaterials,
      totalMaterials: materials.length,
      readingPercent,
      onTimeCount,
      lateCount,
      avgScore,
      gradedCount: gradedScores.length,
    }
  }, [teacher, materials, readingProgress, submissions])

  return (
    <>
      <div className="hero">
        <h1>
          {teacher
            ? 'Kelola pembelajaran sebagai amanah ilmu.'
            : `Assalamu’alaikum, ${profile.full_name.split(' ')[0]}!`}
        </h1>
        <p>
          {teacher
            ? 'Kelola kelas, materi, tugas, pengumpulan, nilai, dan kapasitas storage secara terarah.'
            : 'Belajarlah dengan niat baik, disiplin, dan penuh tanggung jawab.'}
        </p>
        <blockquote>“Ya Tuhanku, tambahkanlah kepadaku ilmu.” — QS. Taha: 114</blockquote>
      </div>


      {/* Papan Pengumuman Kelas — Satu Wadah Utama dengan Garis Pemisah Tipis */}
      <AnnouncementBoard
        teacher={teacher}
        announcements={announcements}
        loading={loadingAnn}
        onOpenCreate={() => setAnnModal(true)}
        onTogglePin={handleTogglePin}
        onRequestDelete={setDeleteTarget}
      />

      <div className="stat-grid">
        {stats.map(([v, l]) => (
          <div className="stat" key={String(l)}>
            <b>{v}</b>
            <span>{l}</span>
          </div>
        ))}
      </div>

      {/* Kartu Prioritas Tindakan (Action Queue) */}
      <section className="stat action-queue-card" aria-label="Prioritas Tindakan">
        <div className="action-queue-head">
          <div>
            <h2>
              {teacher ? '⚡ Prioritas Penilaian Terbaru' : '⚡ 3 Tenggat Terdekat'}
            </h2>
            <small>
              {teacher
                ? recentUngradedSubmissions.length > 0
                  ? `Menampilkan ${recentUngradedSubmissions.length} dari ${pending} pengumpulan yang menunggu penilaian.`
                  : 'Seluruh pengumpulan santri telah selesai dinilai.'
                : upcomingDeadlines.length > 0
                  ? 'Gabungan tugas dan kuis terdekat yang belum diselesaikan.'
                  : 'Semua tugas dan kuis aktif sudah selesai. Pertahankan kedisiplinan Anda!'}
            </small>
          </div>
          <button
            type="button"
            onClick={() => setPage(teacher ? 'Pengumpulan' : 'Agenda')}
          >
            {teacher ? `Lihat Semua (${pending}) →` : 'Lihat Agenda →'}
          </button>
        </div>

        {teacher ? (
          recentUngradedSubmissions.length === 0 ? (
            <div className="action-queue-empty">
              <span>✓ Tidak ada antrean penilaian tertunda saat ini.</span>
            </div>
          ) : (
            <div className="action-queue-list">
              {recentUngradedSubmissions.map((sub) => {
                const isLate = sub.is_late === true || sub.status === 'late'
                return (
                  <div className="action-queue-row" key={sub.id}>
                    <div className="action-queue-info">
                      <div className="action-queue-badges">
                        <span className={`status ${isLate ? 'late' : 'pending'}`}>
                          {isLate ? 'Terlambat' : 'Menunggu Nilai'}
                        </span>
                        <small className="mono-date">Dikirim {date(sub.submitted_at)}</small>
                      </div>
                      <strong>{sub.profiles?.full_name || 'Santri'}</strong>
                      <small className="action-queue-sub">
                        Tugas: {sub.assignments?.title || 'Tanpa Judul'}
                        {sub.file_name ? ` · ${sub.file_name}` : ''}
                      </small>
                    </div>
                    <button
                      type="button"
                      className="primary"
                      onClick={() => setPage('Pengumpulan')}
                    >
                      Periksa →
                    </button>
                  </div>
                )
              })}
            </div>
          )
        ) : upcomingDeadlines.length === 0 ? (
          <div className="action-queue-empty">
            <span>✓ Tidak ada tugas atau kuis yang tertunda.</span>
          </div>
        ) : (
          <div className="action-queue-list">
            {upcomingDeadlines.map((item) => {
              const rem = item.dueAt ? formatRemainingDeadline(item.dueAt, nowTs) : null
              return (
                <div className="action-queue-row" key={item.id}>
                  <div className="action-queue-info">
                    <div className="action-queue-badges">
                      <span className="pill">{item.kind === 'quiz' ? 'Kuis' : 'Tugas'}</span>
                      {rem ? (
                        <>
                          <span className={`deadline-chip ${rem.tone}`}>⏱ {rem.label}</span>
                          <small className="mono-date">Tenggat: {date(item.dueAt!)}</small>
                        </>
                      ) : (
                        <small className="mono-date">Tanpa batas tanggal</small>
                      )}
                    </div>
                    <strong>{item.title}</strong>
                    <small className="action-queue-sub">{item.subtitle}</small>
                  </div>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => setPage(item.kind === 'quiz' ? 'Kuis' : 'Tugas Saya')}
                  >
                    Kerjakan →
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Ringkasan Progres Baca per Kelas untuk Guru */}
      {teacher && (
        <section
          className="stat action-queue-card"
          aria-label="Progres Baca per Kelas"
          style={{ marginTop: '14px' }}
        >
          <div className="action-queue-head">
            <div>
              <h2>📊 Progres Baca per Kelas</h2>
              <small>
                Persentase keterbacaan materi selesai oleh santri aktif pada setiap kelas.
              </small>
            </div>
            <button type="button" onClick={() => setPage('Materi PDF')}>
              Kelola Materi →
            </button>
          </div>

          {loadingReadingSummary ? (
            <div className="skeleton-list" aria-label="Memuat ringkasan progres baca">
              <div className="skeleton-row" />
              <div className="skeleton-row" />
              <div className="skeleton-row" />
            </div>
          ) : classReadingProgress.length === 0 ? (
            <div className="action-queue-empty">
              <span>Belum ada data progres baca kelas.</span>
            </div>
          ) : (
            <div style={{ display: 'grid', gap: '10px' }}>
              {classReadingProgress.map((item) => {
                const tone = item.pct >= 70 ? 'good' : item.pct >= 40 ? 'mid' : 'low'
                return (
                  <div
                    key={item.classId}
                    style={{
                      display: 'grid',
                      gap: '6px',
                      padding: '10px 12px',
                      borderRadius: 'var(--radius-sm)',
                      border: '1px solid var(--border)',
                      background: 'var(--surface-soft)',
                    }}
                  >
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        gap: '8px',
                      }}
                    >
                      <strong style={{ fontSize: '13.5px' }}>{item.className}</strong>
                      <small style={{ color: 'var(--text-muted)', fontSize: '12px' }}>
                        {item.materialsCount} materi · {item.pct}% selesai ({item.completedTotal}/{item.targetTotal})
                      </small>
                    </div>
                    <div className="mini-progress" aria-label={`Progres ${item.className}`}>
                      <span className={tone} style={{ width: `${Math.min(100, item.pct)}%` }} />
                    </div>
                  </div>
                )
              })}
            </div>
          )}
        </section>
      )}

      {/* Kartu Rapor Singkat & Progres Belajar Santri */}
      {!teacher && studentReport && (
        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))',
            gap: '18px',
            marginTop: '22px',
          }}
        >
          <div
            className="stat"
            style={{
              display: 'block',
              textAlign: 'left',
              padding: '20px 22px',
            }}
          >
            <h2 style={{ margin: '0 0 12px', fontSize: '1.05rem', color: 'inherit' }}>
              📊 Rapor Belajar Saya
            </h2>

            <div style={{ marginBottom: '14px' }}>
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  fontSize: '0.88rem',
                  marginBottom: '6px',
                }}
              >
                <span>Progres Membaca Materi</span>
                <b style={{ fontSize: '0.88rem' }}>
                  {studentReport.completedMaterials}/{studentReport.totalMaterials} (
                  {studentReport.readingPercent}%)
                </b>
              </div>
              <div
                style={{
                  width: '100%',
                  height: '10px',
                  borderRadius: '999px',
                  background: 'rgba(128, 128, 128, 0.22)',
                  overflow: 'hidden',
                }}
              >
                <div
                  style={{
                    width: `${studentReport.readingPercent}%`,
                    height: '100%',
                    background: '#10b981',
                  }}
                />
              </div>
            </div>

            <div
              style={{
                display: 'grid',
                gridTemplateColumns: 'repeat(3, 1fr)',
                gap: '8px',
                textAlign: 'center',
                paddingTop: '12px',
                borderTop: '1px solid rgba(128, 128, 128, 0.2)',
              }}
            >
              <div>
                <b style={{ display: 'block', fontSize: '1.1rem', color: '#10b981' }}>
                  {studentReport.avgScore}
                </b>
                <small style={{ opacity: 0.75, color: 'inherit' }}>
                  Rata-rata ({studentReport.gradedCount} nilai)
                </small>
              </div>
              <div>
                <b style={{ display: 'block', fontSize: '1.1rem', color: '#22c55e' }}>
                  {studentReport.onTimeCount}
                </b>
                <small style={{ opacity: 0.75, color: 'inherit' }}>Tepat waktu</small>
              </div>
              <div>
                <b style={{ display: 'block', fontSize: '1.1rem', color: '#f59e0b' }}>
                  {studentReport.lateCount}
                </b>
                <small style={{ opacity: 0.75, color: 'inherit' }}>Terlambat</small>
              </div>
            </div>

            <div style={{ display: 'flex', gap: '8px', marginTop: '14px', flexWrap: 'wrap' }}>
              <button type="button" onClick={() => setPage('Materi')}>
                Lanjut Baca Materi →
              </button>
              <button type="button" onClick={() => setPage('Tugas Saya')}>
                Cek Tugas →
              </button>
            </div>
          </div>

          {leaderboard.length > 0 && (
            <div
              className="stat"
              style={{
                display: 'block',
                textAlign: 'left',
                padding: '20px 22px',
              }}
            >
              <h2 style={{ margin: '0 0 12px', fontSize: '1.05rem', color: 'inherit' }}>
                🏆 5 Santri Teraktif di Kelas
              </h2>
              <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
                {leaderboard.map((row, idx) => {
                  const isMe = row.student_id === profile.id
                  return (
                    <div
                      key={row.student_id}
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '10px 12px',
                        borderRadius: '10px',
                        background: isMe
                          ? 'rgba(16, 185, 129, 0.12)'
                          : 'rgba(128, 128, 128, 0.06)',
                        border: isMe
                          ? '1px solid rgba(16, 185, 129, 0.42)'
                          : '1px solid rgba(128, 128, 128, 0.22)',
                        fontSize: '0.88rem',
                      }}
                    >
                      <div>
                        <b style={{ fontSize: '0.9rem' }}>
                          #{idx + 1} {row.full_name} {isMe ? '(Saya)' : ''}
                        </b>
                        <small
                          style={{
                            display: 'block',
                            opacity: 0.75,
                            marginTop: '2px',
                            color: 'inherit',
                          }}
                        >
                          {row.completed_materials} materi selesai · {row.submitted_assignments}{' '}
                          tugas
                        </small>
                      </div>
                      <span className="pill">
                        {row.average_score > 0 ? `Rata-rata ${row.average_score}` : 'Aktif'}
                      </span>
                    </div>
                  )
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {teacher && (
        <div className="quick" style={{ marginTop: '22px' }}>
          <h2>Aksi cepat</h2>
          <div>
            {[
              ['Agenda', 'Agenda tenggat'],
              ['Kelas', 'Tambah kelas'],
              ['Materi PDF', 'Unggah PDF'],
              ['Tugas', 'Buat tugas'],
              ['Kuis', 'Kelola kuis'],
              ['Pengumpulan', 'Periksa tugas'],
              ['Rekap Nilai', 'Rekap nilai'],
              ['Storage', 'Kelola storage'],
            ].map(([p, l]) => (
              <button type="button" key={p} onClick={() => setPage(p)}>
                {l}
                <span>→</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {annModal && teacher && (
        <Modal title="Buat Pengumuman Kelas" onClose={() => !savingAnn && setAnnModal(false)}>
          <form onSubmit={handleSaveAnnouncement}>
            <Field label="Judul Pengumuman">
              <input
                name="title"
                placeholder="Contoh: Jadwal Praktik & Link Zoom Pertemuan"
                required
              />
            </Field>
            <Field label="Target Kelas">
              <select name="class_id" defaultValue="">
                <option value="">Semua Kelas</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Isi Pengumuman">
              <textarea
                name="content"
                rows={4}
                placeholder="Tulis informasi lengkap, jadwal, atau tautan di sini..."
                required
              />
            </Field>
            <label
              style={{
                display: 'flex',
                alignItems: 'center',
                gap: '8px',
                marginBottom: '12px',
                fontSize: '0.9rem',
                cursor: 'pointer',
              }}
            >
              <input type="checkbox" name="pinned" defaultChecked style={{ width: 'auto' }} />
              <span>Sematkan pengumuman di posisi paling atas</span>
            </label>
            <button className="primary full" disabled={savingAnn}>
              {savingAnn ? 'Menerbitkan...' : 'Terbitkan Pengumuman'}
            </button>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Pengumuman"
        message={`Hapus pengumuman "${deleteTarget?.title || ''}"?`}
        confirmText="Hapus"
        danger
        onConfirm={confirmDeleteAnnouncement}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}
