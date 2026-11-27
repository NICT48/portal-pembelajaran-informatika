import { useMemo, useState } from 'react'
import type { Profile, Submission } from '../lib/types'
import { gradeSubmission, signedUrl } from '../lib/api'
import { date, Empty, Field, Modal, PageHead } from '../components/UI'

type SubmissionExtended = Submission & {
  submission_type?: 'file' | 'link' | 'code' | null
  submission_url?: string | null
  submission_text?: string | null
  is_late?: boolean | null
  note?: string | null
  assignments?: {
    title: string
    maximum_score?: number
    due_at?: string
  }
}

function escapeCsvCell(value: string | number | null | undefined) {
  const str = value == null ? '' : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
) {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]
  const csvContent = '\uFEFF' + lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

function checkIsLate(s: SubmissionExtended) {
  if (s.is_late === true) return true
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
  const [selected, setSelected] = useState<SubmissionExtended | null>(null)
  const [codePreview, setCodePreview] = useState<SubmissionExtended | null>(null)
  const [copiedCode, setCopiedCode] = useState(false)
  const [search, setSearch] = useState('')
  const [assignmentFilter, setAssignmentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [timelinessFilter, setTimelinessFilter] = useState('')

  const items = submissions as SubmissionExtended[]

  const assignmentOptions = useMemo(() => {
    const map = new Map<string, string>()
    for (const s of items) {
      if (s.assignment_id && s.assignments?.title) {
        map.set(s.assignment_id, s.assignments.title)
      }
    }
    return Array.from(map.entries()).map(([id, title]) => ({ id, title }))
  }, [items])

  const filteredSubmissions = useMemo(() => {
    if (profile.role !== 'teacher') return items
    const keyword = search.trim().toLowerCase()
    return items.filter((s) => {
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
  }, [profile.role, items, search, assignmentFilter, statusFilter, timelinessFilter])

  async function grade(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected) return
    const f = new FormData(e.currentTarget)
    await gradeSubmission(selected.id, Number(f.get('score')), String(f.get('feedback')))
    setSelected(null)
    reload()
  }

  async function openSubmissionWork(s: SubmissionExtended) {
    const subType = s.submission_type || 'file'
    if (subType === 'link' && s.submission_url) {
      window.open(s.submission_url, '_blank', 'noopener,noreferrer')
      return
    }
    if (subType === 'code' && s.submission_text) {
      setCopiedCode(false)
      setCodePreview(s)
      return
    }
    if (!s.file_path) return
    location.href = await signedUrl('submissions', s.file_path)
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

      {profile.role === 'teacher' && items.length > 0 && (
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
            <option value="submitted">submitted (Belum dinilai)</option>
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
              subType === 'link'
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
                    <button disabled={!canOpen} onClick={() => openSubmissionWork(s)}>
                      {openLabel}
                    </button>
                    {profile.role === 'teacher' && (
                      <button onClick={() => setSelected(s)}>Nilai</button>
                    )}
                  </div>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {selected && (
        <Modal title="Nilai tugas" onClose={() => setSelected(null)}>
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
            <button className="primary full">Simpan nilai</button>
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
                  await navigator.clipboard.writeText(codePreview.submission_text)
                  setCopiedCode(true)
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
