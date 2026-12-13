import { useMemo, useState } from 'react'
import type { Profile, Submission } from '../lib/types'
import { gradeSubmission, signedUrl } from '../lib/api'
import { date, downloadCsvFile, isSafeHttpUrl } from '../lib/format'
import { Empty, Field, Modal, PageHead } from '../components/UI'
import { useToast } from '../components/toastContext'

function checkIsLate(s: Submission) {
  if (s.is_late === true || s.status === 'late') return true
  const dueStr = s.assignments?.due_at
  if (dueStr && s.submitted_at) {
    return new Date(s.submitted_at).getTime() > new Date(dueStr).getTime()
  }
  return false
}

export default function SubmissionsPage({
  profile,
  submissions,
  reload,
}: {
  profile: Profile
  submissions: Submission[]
  reload: () => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [selected, setSelected] = useState<Submission | null>(null)
  const [gradingBusy, setGradingBusy] = useState(false)
  const [openingId, setOpeningId] = useState<string | null>(null)
  const [codePreview, setCodePreview] = useState<Submission | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const [search, setSearch] = useState('')
  const [assignmentFilter, setAssignmentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [timelinessFilter, setTimelinessFilter] = useState('')

  const assignmentOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const s of submissions) {
      if (s.assignment_id && s.assignments?.title) {
        map.set(s.assignment_id, s.assignments.title)
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }))
  }, [submissions])

  const filteredSubmissions = useMemo(() => {
    if (profile.role !== 'teacher') return submissions
    const keyword = search.trim().toLowerCase()
    return submissions.filter((s) => {
      if (assignmentFilter && s.assignment_id !== assignmentFilter) return false
      if (statusFilter && s.status !== statusFilter) return false
      if (timelinessFilter) {
        const late = checkIsLate(s)
        if (timelinessFilter === 'late' && !late) return false
        if (timelinessFilter === 'ontime' && late) return false
      }
      if (keyword) {
        const studentName = (s.profiles?.full_name || '').toLowerCase()
        const taskTitle = (s.assignments?.title || '').toLowerCase()
        if (!studentName.includes(keyword) && !taskTitle.includes(keyword)) return false
      }
      return true
    })
  }, [profile.role, submissions, search, assignmentFilter, statusFilter, timelinessFilter])

  async function grade(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected || gradingBusy) return
    setGradingBusy(true)
    try {
      const f = new FormData(e.currentTarget)
      await gradeSubmission(selected.id, Number(f.get('score')), String(f.get('feedback') || ''))
      toastSuccess('Nilai dan umpan balik berhasil disimpan.')
      setSelected(null)
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal menyimpan nilai.')
    } finally {
      setGradingBusy(false)
    }
  }

  async function openSubmissionWork(s: Submission) {
    const subType = s.submission_type || 'file'
    if (subType === 'link' && s.submission_url) {
      if (!isSafeHttpUrl(s.submission_url)) {
        toastError('Tautan tidak valid atau menggunakan protokol yang tidak aman.')
        return
      }
      window.open(s.submission_url, '_blank', 'noopener,noreferrer')
      return
    }
    if (subType === 'code' && s.submission_text) {
      setCopiedCode(false)
      setCodePreview(s)
      return
    }
    if (!s.file_path || openingId) return
    setOpeningId(s.id)
    try {
      const url = await signedUrl('submissions', s.file_path)
      window.open(url, '_blank', 'noopener,noreferrer')
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal membuka berkas jawaban.')
    } finally {
      setOpeningId(null)
    }
  }

  function exportGradesCsv() {
    const headers = [
      'No',
      'Nama Santri',
      'Judul Tugas',
      'Jenis Jawaban',
      'Status Penilaian',
      'Ketepatan Waktu',
      'Nilai',
      'Nilai Maksimal',
      'Berkas / Tautan',
      'Waktu Pengumpulan',
      'Umpan Balik',
    ]

    const rows = filteredSubmissions.map((s, index) => {
      const subType =
        s.submission_type === 'link'
          ? 'Tautan'
          : s.submission_type === 'code'
            ? 'Kode/Teks'
            : 'Berkas'
      return [
        index + 1,
        s.profiles?.full_name || '-',
        s.assignments?.title || '-',
        subType,
        s.status,
        checkIsLate(s) ? 'Terlambat' : 'Tepat Waktu',
        s.score ?? '',
        s.assignments?.maximum_score ?? 100,
        s.submission_url || s.file_name || '-',
        s.submitted_at ? date(s.submitted_at) : '-',
        s.feedback || '',
      ]
    })

    const dateStamp = new Date().toISOString().slice(0, 10)
    downloadCsvFile(`rekap-nilai-tugas-${dateStamp}.csv`, headers, rows)
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Pengumpulan Tugas' : 'Pengumpulan Saya'}
        text={
          profile.role === 'teacher'
            ? 'Periksa berkas, tautan, atau kode jawaban santri, lalu beri nilai dan umpan balik.'
            : 'Pantau status, ketepatan waktu, nilai, dan umpan balik Guru.'
        }
        action={
          profile.role === 'teacher' && filteredSubmissions.length > 0 ? (
            <button type="button" onClick={exportGradesCsv}>
              📥 Unduh Rekap (.CSV)
            </button>
          ) : undefined
        }
      />

      {profile.role === 'teacher' && submissions.length > 0 && (
        <div className="filters">
          <input
            placeholder="Cari nama santri atau judul tugas..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select
            value={assignmentFilter}
            onChange={(e) => setAssignmentFilter(e.target.value)}
          >
            <option value="">Semua tugas</option>
            {assignmentOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.title}
              </option>
            ))}
          </select>
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
            <option value="">Semua status</option>
            <option value="submitted">submitted (Baru masuk)</option>
            <option value="updated">updated (Diperbarui)</option>
            <option value="late">late (Terlambat)</option>
            <option value="graded">graded (Sudah dinilai)</option>
          </select>
          <select
            value={timelinessFilter}
            onChange={(e) => setTimelinessFilter(e.target.value)}
          >
            <option value="">Semua waktu</option>
            <option value="ontime">✓ Tepat waktu</option>
            <option value="late">⏰ Terlambat</option>
          </select>
        </div>
      )}

      {filteredSubmissions.length === 0 ? (
        <Empty text="Belum ada pengumpulan." />
      ) : (
        <div className="list">
          {filteredSubmissions.map((s) => {
            const late = checkIsLate(s)
            const subType = s.submission_type || 'file'
            const canOpen =
              (subType === 'link' && Boolean(s.submission_url)) ||
              (subType === 'code' && Boolean(s.submission_text)) ||
              Boolean(s.file_path)

            const openLabel =
              openingId === s.id
                ? 'Membuka...'
                : subType === 'link'
                  ? '🔗 Buka Tautan'
                  : subType === 'code'
                    ? '💻 Lihat Kode'
                    : s.file_path
                      ? 'Buka'
                      : 'Dihapus'

            return (
              <article className="list-item" key={s.id}>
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
                    <span className={`status ${s.status}`}>{s.status}</span>
                    {late ? (
                      <span
                        className="status pending"
                        style={{ background: '#fee2e2', color: '#991b1b' }}
                      >
                        ⏰ Terlambat
                      </span>
                    ) : (
                      <span className="status graded">✓ Tepat Waktu</span>
                    )}
                    {subType === 'link' && <span className="pill">🔗 Tautan</span>}
                    {subType === 'code' && <span className="pill">💻 Kode/Teks</span>}
                  </div>
                  <h3>
                    {profile.role === 'teacher' ? s.profiles?.full_name : s.assignments?.title}
                  </h3>
                  <p>{profile.role === 'teacher' && s.assignments?.title}</p>
                  <small>
                    {s.submission_url || s.file_name} · {date(s.submitted_at)}
                  </small>
                  {s.note && (
                    <p style={{ fontSize: '0.86rem', color: '#475569', marginTop: '4px' }}>
                      <b>Catatan:</b> {s.note}
                    </p>
                  )}
                  {s.feedback && (
                    <blockquote>
                      <b>Umpan balik:</b> {s.feedback}
                    </blockquote>
                  )}
                </div>
                <div className="score">
                  <b>{s.score ?? '-'}</b>
                  <div className="actions">
                    <button
                      type="button"
                      disabled={!canOpen || openingId === s.id}
                      onClick={() => openSubmissionWork(s)}
                    >
                      {openLabel}
                    </button>
                    {profile.role === 'teacher' && (
                      <button type="button" onClick={() => setSelected(s)}>
                        Nilai
                      </button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {selected && (
        <Modal title="Nilai tugas" onClose={() => !gradingBusy && setSelected(null)}>
          <form onSubmit={grade}>
            <Field label={`Nilai 0–${selected.assignments?.maximum_score || 100}`}>
              <input
                name="score"
                type="number"
                min="0"
                max={selected.assignments?.maximum_score || 100}
                defaultValue={selected.score ?? ''}
                required
              />
            </Field>
            <Field label="Umpan balik">
              <textarea name="feedback" defaultValue={selected.feedback || ''} required />
            </Field>
            <button className="primary full" disabled={gradingBusy}>
              {gradingBusy ? 'Menyimpan...' : 'Simpan nilai'}
            </button>
          </form>
        </Modal>
      )}

      {codePreview && (
        <Modal
          title={`Jawaban Kode/Teks — ${codePreview.profiles?.full_name || 'Santri'}`}
          onClose={() => setCodePreview(null)}
        >
          <div style={{ display: 'flex', flexDirection: 'column', gap: '10px' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <small style={{ color: '#64748b' }}>
                {codePreview.assignments?.title} · {date(codePreview.submitted_at)}
              </small>
              <button
                type="button"
                onClick={async () => {
                  if (!codePreview.submission_text) return
                  try {
                    await navigator.clipboard.writeText(codePreview.submission_text)
                    setCopiedCode(true)
                    toastSuccess('Jawaban disalin ke clipboard.')
                  } catch {
                    toastError('Browser membatasi akses clipboard.')
                  }
                }}
              >
                {copiedCode ? '✓ Tersalin' : '📋 Salin Jawaban'}
              </button>
            </div>
            <pre
              style={{
                background: '#0f172a',
                color: '#f8fafc',
                padding: '14px',
                borderRadius: '10px',
                overflowX: 'auto',
                maxHeight: '380px',
                fontSize: '0.86rem',
                lineHeight: 1.5,
                margin: 0,
              }}
            >
              {codePreview.submission_text}
            </pre>
          </div>
        </Modal>
      )}
    </>
  )
}

