import { useMemo, useState } from 'react'
import type { Profile, Submission } from '../lib/types'
import { gradeSubmission, signedUrl } from '../lib/api'
import { date, Empty, Field, Modal, PageHead } from '../components/UI'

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

export default function SubmissionsPage({
  profile,
  submissions,
  reload,
}: {
  profile: Profile
  submissions: Submission[]
  reload: () => void
}) {
  const [selected, setSelected] = useState<Submission | null>(null)
  const [search, setSearch] = useState('')
  const [assignmentFilter, setAssignmentFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')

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
      if (keyword) {
        const studentName = (s.profiles?.full_name || '').toLowerCase()
        const taskTitle = (s.assignments?.title || '').toLowerCase()
        if (!studentName.includes(keyword) && !taskTitle.includes(keyword)) return false
      }
      return true
    })
  }, [profile.role, submissions, search, assignmentFilter, statusFilter])

  async function grade(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected) return
    const f = new FormData(e.currentTarget)
    await gradeSubmission(selected.id, Number(f.get('score')), String(f.get('feedback')))
    setSelected(null)
    reload()
  }

  async function download(s: Submission) {
    if (!s.file_path) return
    location.href = await signedUrl('submissions', s.file_path)
  }

  function exportGradesCsv() {
    const headers = [
      'No',
      'Nama Santri',
      'Judul Tugas',
      'Status',
      'Nilai',
      'Nilai Maksimal',
      'Nama Berkas',
      'Waktu Pengumpulan',
      'Umpan Balik',
    ]

    const rows = filteredSubmissions.map((s, index) => [
      index + 1,
      s.profiles?.full_name || '-',
      s.assignments?.title || '-',
      s.status,
      s.score ?? '',
      s.assignments?.maximum_score ?? 100,
      s.file_name || '-',
      s.submitted_at ? date(s.submitted_at) : '-',
      s.feedback || '',
    ])

    const dateStamp = new Date().toISOString().slice(0, 10)
    downloadCsvFile(`rekap-nilai-tugas-${dateStamp}.csv`, headers, rows)
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Pengumpulan Tugas' : 'Pengumpulan Saya'}
        text={
          profile.role === 'teacher'
            ? 'Periksa, nilai, beri umpan balik, atau unduh rekap nilai CSV.'
            : 'Pantau status, nilai, dan umpan balik Guru.'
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
            <option value="submitted">submitted (Belum dinilai)</option>
            <option value="graded">graded (Sudah dinilai)</option>
          </select>
        </div>
      )}

      {filteredSubmissions.length === 0 ? (
        <Empty text="Belum ada pengumpulan." />
      ) : (
        <div className="list">
          {filteredSubmissions.map((s) => (
            <article className="list-item" key={s.id}>
              <div>
                <span className={`status ${s.status}`}>{s.status}</span>
                <h3>{profile.role === 'teacher' ? s.profiles?.full_name : s.assignments?.title}</h3>
                <p>{profile.role === 'teacher' && s.assignments?.title}</p>
                <small>
                  {s.file_name} · {date(s.submitted_at)}
                </small>
                {s.feedback && (
                  <blockquote>
                    <b>Umpan balik:</b> {s.feedback}
                  </blockquote>
                )}
              </div>
              <div className="score">
                <b>{s.score ?? '-'}</b>
                <div className="actions">
                  <button disabled={!s.file_path} onClick={() => download(s)}>
                    {s.file_path ? 'Buka' : 'Dihapus'}
                  </button>
                  {profile.role === 'teacher' && (
                    <button onClick={() => setSelected(s)}>Nilai</button>
                  )}
                </div>
              </div>
            </article>
          ))}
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
    </>
  )
}
