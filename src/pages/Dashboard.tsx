import { useCallback, useEffect, useMemo, useState } from 'react'
import type { Assignment, ClassRoom, Material, Profile, Submission } from '../lib/types'
import type { ReadingProgress } from '../lib/readingProgress'
import {
  createAnnouncement,
  deleteAnnouncement,
  getClassLeaderboard,
  listAnnouncements,
  togglePinAnnouncement,
  type Announcement,
  type ClassLeaderboardRow,
} from '../lib/announcements'
import { date } from '../lib/format'
import { Field, Modal } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'

type SubmissionWithDue = Submission & {
  is_late?: boolean | null
  assignments?: {
    title: string
    maximum_score?: number
    due_at?: string
  }
}

function getErrorMessage(err: unknown, fallback: string): string {
  if (err instanceof Error && err.message) return err.message
  if (typeof err === 'object' && err !== null && 'message' in err) {
    const e = err as { message?: string; details?: string; hint?: string; code?: string }
    const parts = [e.message, e.details, e.hint].filter(Boolean)
    if (parts.length > 0) {
      return e.code ? `[${e.code}] ${parts.join(' — ')}` : parts.join(' — ')
    }
  }
  return fallback
}

function formatRemainingDeadline(
  dueAt: string,
  nowMs: number
): { label: string; tone: 'overdue' | 'urgent' | 'normal' } {
  const diffMs = new Date(dueAt).getTime() - nowMs
  if (Number.isNaN(diffMs)) {
    return { label: 'Tenggat aktif', tone: 'normal' }
  }
  if (diffMs <= 0) {
    return { label: 'Tenggat terlewat', tone: 'overdue' }
  }
  const totalMinutes = Math.floor(diffMs / 60000)
  const days = Math.floor(totalMinutes / 1440)
  const hours = Math.floor((totalMinutes % 1440) / 60)
  const minutes = totalMinutes % 60

  if (days >= 1) {
    return {
      label: `Sisa ${days} hari ${hours} jam`,
      tone: days <= 1 ? 'urgent' : 'normal',
    }
  }
  if (hours >= 1) {
    return {
      label: `Sisa ${hours} jam ${minutes} mnt`,
      tone: hours < 12 ? 'urgent' : 'normal',
    }
  }
  if (minutes >= 1) {
    return {
      label: `Sisa ${minutes} menit`,
      tone: 'urgent',
    }
  }
  return { label: 'Kurang dari 1 menit', tone: 'urgent' }
}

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
    if (teacher) return
    getClassLeaderboard()
      .then((rows) => setLeaderboard(rows))
      .catch(() => {})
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
    (a) => !submissions.some((s) => s.assignment_id === a.id)
  ).length

  // Antrean Prioritas Guru: 3 pengumpulan santri terbaru yang belum dinilai
  const recentUngradedSubmissions = useMemo(() => {
    if (!teacher) return []
    return submissions
      .filter((s) => s.status !== 'graded')
      .sort((a, b) => new Date(b.submitted_at).getTime() - new Date(a.submitted_at).getTime())
      .slice(0, 3)
  }, [teacher, submissions])

  // Antrean Prioritas Santri: tugas belum dikumpulkan dengan tenggat terdekat
  const upcomingStudentAssignments = useMemo(() => {
    if (teacher) return []
    return assignments
      .filter(
        (a) =>
          (a.status === 'active' || !a.status) &&
          !submissions.some((s) => s.assignment_id === a.id)
      )
      .sort((a, b) => new Date(a.due_at).getTime() - new Date(b.due_at).getTime())
      .slice(0, 3)
  }, [teacher, assignments, submissions])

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
        (dueStr ? new Date(s.submitted_at).getTime() > new Date(dueStr).getTime() : false)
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
        <span className="pill">INFORMATIKA VII–XII</span>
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
      {(teacher || announcements.length > 0) && (
        <section className="stat announcement-board">
          <div className="announcement-board-head">
            <div>
              <h2>📢 Papan Pengumuman Kelas</h2>
              <small>
                {teacher
                  ? 'Sematkan jadwal ujian, tautan pertemuan, atau info penting untuk santri.'
                  : 'Informasi dan pengumuman terbaru dari Guru.'}
              </small>
            </div>
            {teacher && (
              <button type="button" className="primary" onClick={() => setAnnModal(true)}>
                + Buat Pengumuman
              </button>
            )}
          </div>

          {loadingAnn ? (
            <div className="announcement-empty">
              <small>Memuat pengumuman...</small>
            </div>
          ) : announcements.length === 0 ? (
            teacher && (
              <div className="announcement-empty">
                <p>
                  Belum ada pengumuman aktif. Klik <b>+ Buat Pengumuman</b> untuk menyampaikan info
                  ke santri.
                </p>
              </div>
            )
          ) : (
            <div className="announcement-list">
              {announcements.map((ann) => (
                <article
                  key={ann.id}
                  className={`announcement-row ${ann.pinned ? 'is-pinned' : ''}`}
                >
                  <div className="announcement-row-body">
                    <div className="announcement-row-meta">
                      {ann.pinned && <span className="badge-pinned">📌 Disematkan</span>}
                      <span className="pill">
                        {ann.classes?.name ? `Kelas ${ann.classes.name}` : 'Semua Kelas'}
                      </span>
                      <small className="mono-date">{date(ann.created_at)}</small>
                    </div>
                    <strong className="announcement-row-title">{ann.title}</strong>
                    <p className="announcement-row-text">{ann.content}</p>
                  </div>

                  {teacher && (
                    <div className="announcement-row-actions">
                      <button type="button" onClick={() => handleTogglePin(ann)}>
                        {ann.pinned ? 'Lepas' : '📌 Sematkan'}
                      </button>
                      <button
                        type="button"
                        className="danger"
                        onClick={() => setDeleteTarget(ann)}
                      >
                        Hapus
                      </button>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>
      )}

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
              {teacher ? '⚡ Prioritas Penilaian Terbaru' : '⚡ Tugas Mendekati Tenggat'}
            </h2>
            <small>
              {teacher
                ? recentUngradedSubmissions.length > 0
                  ? `Menampilkan ${recentUngradedSubmissions.length} dari ${pending} pengumpulan yang menunggu penilaian.`
                  : 'Seluruh pengumpulan santri telah selesai dinilai.'
                : upcomingStudentAssignments.length > 0
                  ? 'Segera selesaikan dan unggah tugas berikut sebelum batas waktu berakhir.'
                  : 'Semua tugas aktif sudah dikumpulkan. Pertahankan kedisiplinan Anda!'}
            </small>
          </div>
          <button
            type="button"
            onClick={() => setPage(teacher ? 'Pengumpulan' : 'Tugas Saya')}
          >
            {teacher ? `Lihat Semua (${pending}) →` : 'Semua Tugas →'}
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
        ) : upcomingStudentAssignments.length === 0 ? (
          <div className="action-queue-empty">
            <span>✓ Tidak ada tugas yang tertunda.</span>
          </div>
        ) : (
          <div className="action-queue-list">
            {upcomingStudentAssignments.map((task) => {
              const rem = formatRemainingDeadline(task.due_at, nowTs)
              return (
                <div className="action-queue-row" key={task.id}>
                  <div className="action-queue-info">
                    <div className="action-queue-badges">
                      <span className={`deadline-chip ${rem.tone}`}>⏱ {rem.label}</span>
                      <small className="mono-date">Tenggat: {date(task.due_at)}</small>
                    </div>
                    <strong>{task.title}</strong>
                    {task.description && (
                      <small className="action-queue-sub">
                        {task.description.length > 95
                          ? `${task.description.slice(0, 95)}...`
                          : task.description}
                      </small>
                    )}
                  </div>
                  <button
                    type="button"
                    className="primary"
                    onClick={() => setPage('Tugas Saya')}
                  >
                    Kerjakan →
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </section>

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
              ['Kelas', 'Tambah kelas'],
              ['Materi PDF', 'Unggah PDF'],
              ['Tugas', 'Buat tugas'],
              ['Pengumpulan', 'Periksa tugas'],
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
