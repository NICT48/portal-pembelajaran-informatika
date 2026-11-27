import { useState } from 'react'
import type { Assignment, ClassRoom, Profile, Submission } from '../lib/types'
import { createAssignment, deleteAssignment, signedUrl, submitWork } from '../lib/api'
import { supabase } from '../lib/supabase'
import { date, Empty, Field, Modal, PageHead } from '../components/UI'

type SubmissionMode = 'file' | 'link' | 'code' | 'any'

type AssignmentExtended = Assignment & {
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
  submission_mode?: SubmissionMode | null
  allow_late?: boolean | null
}

type SubmissionExtended = Submission & {
  submission_type?: 'file' | 'link' | 'code' | null
  submission_url?: string | null
  submission_text?: string | null
  is_late?: boolean | null
}

const MAX_ASSIGNMENT_PDF_BYTES = 10 * 1024 * 1024 // 10 MB
const MAX_SUBMISSION_BYTES = 2 * 1024 * 1024 // 2 MB

function sanitizeFileName(name: string) {
  return name.replace(/[^a-zA-Z0-9._-]+/g, '_')
}

function isCompressibleImage(file: File) {
  if (file.type === 'image/jpeg' || file.type === 'image/png' || file.type === 'image/webp') {
    return true
  }
  return /\.(jpe?g|png|webp)$/i.test(file.name)
}

async function compressImageFile(file: File): Promise<File> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Gagal membaca gambar untuk dikompres.'))
      el.src = objectUrl
    })

    const maxDim = 1280
    let targetW = img.naturalWidth || img.width
    let targetH = img.naturalHeight || img.height

    if (targetW > maxDim || targetH > maxDim) {
      if (targetW >= targetH) {
        targetH = Math.round((targetH * maxDim) / targetW)
        targetW = maxDim
      } else {
        targetW = Math.round((targetW * maxDim) / targetH)
        targetH = maxDim
      }
    }

    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, targetW)
    canvas.height = Math.max(1, targetH)

    const ctx = canvas.getContext('2d')
    if (!ctx) return file

    ctx.fillStyle = '#ffffff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height)

    const qualities = [0.78, 0.65, 0.52]
    let bestBlob: Blob | null = null

    for (const q of qualities) {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/jpeg', q)
      )
      if (!blob) continue
      bestBlob = blob
      if (blob.size <= 450 * 1024) break
    }

    if (!bestBlob || bestBlob.size >= file.size) {
      return file
    }

    const baseName = file.name.replace(/\.[^.]+$/, '')
    return new File([bestBlob], `${baseName}.jpg`, {
      type: 'image/jpeg',
      lastModified: Date.now(),
    })
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function getModeLabel(mode?: SubmissionMode | null) {
  if (mode === 'link') return '🔗 Tautan Proyek'
  if (mode === 'code') return '💻 Kode / Teks'
  if (mode === 'any') return '✨ Berkas / Tautan / Kode'
  return '📎 Unggah Berkas'
}

export default function AssignmentsPage({
  profile,
  assignments,
  classes,
  submissions,
  reload,
}: {
  profile: Profile
  assignments: Assignment[]
  classes: ClassRoom[]
  submissions: Submission[]
  reload: () => void
}) {
  const [open, setOpen] = useState(false)
  const [selected, setSelected] = useState<AssignmentExtended | null>(null)
  const [activeSubmitTab, setActiveSubmitTab] = useState<'file' | 'link' | 'code'>('file')
  const [pdfModal, setPdfModal] = useState<{ title: string; url: string } | null>(null)
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusNote, setStatusNote] = useState('')

  const items = assignments as AssignmentExtended[]
  const typedSubmissions = submissions as SubmissionExtended[]

  function openSubmitModal(a: AssignmentExtended) {
    const mode = a.submission_mode || 'file'
    if (mode === 'link') setActiveSubmitTab('link')
    else if (mode === 'code') setActiveSubmitTab('code')
    else setActiveSubmitTab('file')
    setSelected(a)
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    setStatusNote('')

    let uploadedPath: string | null = null

    try {
      const f = new FormData(e.currentTarget)
      const title = String(f.get('title')).trim()
      const description = String(f.get('description')).trim()
      const due_at = String(f.get('due'))
      const maximum_score = Number(f.get('score'))
      const classIds = f.getAll('classes').map(String)
      const submission_mode = String(f.get('submission_mode') || 'file') as SubmissionMode
      const allow_late = String(f.get('allow_late') || 'true') === 'true'
      const rawFile = f.get('file')
      const attachment = rawFile instanceof File && rawFile.size > 0 ? rawFile : null

      if (attachment) {
        if (attachment.size > MAX_ASSIGNMENT_PDF_BYTES) {
          throw new Error('Ukuran lampiran PDF maksimal 10 MB.')
        }
        setStatusNote('Mengunggah lampiran PDF soal...')
        const storagePath = `${profile.id}/assignments/${Date.now()}_${sanitizeFileName(attachment.name)}`
        const { error: uploadErr } = await supabase.storage
          .from('materials')
          .upload(storagePath, attachment, {
            contentType: attachment.type || 'application/pdf',
            upsert: false,
          })
        if (uploadErr) throw uploadErr
        uploadedPath = storagePath
      }

      setStatusNote('Menerbitkan tugas...')

      const beforeRes = await supabase
        .from('assignments')
        .select('id')
        .eq('teacher_id', profile.id)
      const beforeIds = new Set((beforeRes.data || []).map((r) => String(r.id)))

      await createAssignment({
        title,
        description,
        due_at,
        maximum_score,
        classIds,
        teacherId: profile.id,
      })

      const afterRes = await supabase
        .from('assignments')
        .select('id, title')
        .eq('teacher_id', profile.id)

      const createdRow =
        (afterRes.data || []).find((r) => !beforeIds.has(String(r.id))) ||
        (afterRes.data || []).find((r) => r.title === title)

      if (createdRow) {
        const updatePayload: Record<string, unknown> = {
          submission_mode,
          allow_late,
        }
        if (uploadedPath && attachment) {
          updatePayload.file_path = uploadedPath
          updatePayload.file_name = attachment.name
          updatePayload.file_size = attachment.size
        }

        const { error: updateErr } = await supabase
          .from('assignments')
          .update(updatePayload)
          .eq('id', createdRow.id)

        if (updateErr) {
          throw new Error(
            'Tugas terbit, tetapi pengaturan mode/lampiran gagal disimpan. Pastikan skrip SQL Tahap 5 sudah dijalankan.'
          )
        }
      }

      setOpen(false)
      reload()
    } catch (err) {
      if (uploadedPath) {
        await supabase.storage.from('materials').remove([uploadedPath]).catch(() => {})
      }
      alert(err instanceof Error ? err.message : 'Gagal membuat tugas.')
    } finally {
      setBusy(false)
      setStatusNote('')
    }
  }

  async function openAttachment(a: AssignmentExtended) {
    if (!a.file_path || openingPdfId) return
    setOpeningPdfId(a.id)
    try {
      const url = await signedUrl('materials', a.file_path)
      setPdfModal({ title: a.file_name || `Lampiran: ${a.title}`, url })
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal membuka lampiran soal PDF.')
    } finally {
      setOpeningPdfId(null)
    }
  }

  async function handleDelete(a: AssignmentExtended) {
    if (!confirm('Hapus tugas ini?')) return
    try {
      if (a.file_path) {
        await supabase.storage.from('materials').remove([a.file_path]).catch(() => {})
      }
      await deleteAssignment(a.id)
      reload()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal menghapus tugas.')
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected || busy) return
    setBusy(true)
    setStatusNote('')

    try {
      const nowIso = new Date().toISOString()
      const isLate = selected.due_at
        ? new Date(nowIso).getTime() > new Date(selected.due_at).getTime()
        : false

      if (isLate && selected.allow_late === false) {
        throw new Error('Maaf, tenggat pengumpulan tugas ini sudah ditutup oleh Guru.')
      }

      const f = new FormData(e.currentTarget)
      const note = String(f.get('note') || '').trim()
      const existingSub = typedSubmissions.find((s) => s.assignment_id === selected.id)

      if (activeSubmitTab === 'file') {
        const rawFile = f.get('file') as File
        if (!rawFile || rawFile.size === 0) {
          throw new Error('Silakan pilih berkas jawaban terlebih dahulu.')
        }

        let finalFile = rawFile

        if (isCompressibleImage(rawFile)) {
          const beforeKb = Math.round(rawFile.size / 1024)
          setStatusNote(`Mengompres foto (${beforeKb} KB)...`)
          finalFile = await compressImageFile(rawFile)
          const afterKb = Math.round(finalFile.size / 1024)
          setStatusNote(`Mengunggah foto (${beforeKb} KB → ${afterKb} KB)...`)
        } else {
          setStatusNote('Mengunggah berkas...')
        }

        if (finalFile.size > MAX_SUBMISSION_BYTES) {
          throw new Error(
            `Ukuran berkas (${(finalFile.size / (1024 * 1024)).toFixed(2)} MB) melebihi batas maksimal 2 MB.`
          )
        }

        await submitWork({
          assignment: selected,
          studentId: profile.id,
          file: finalFile,
          note,
        })

        // Tandai tipe pengumpulan & status keterlambatan
        await supabase
          .from('submissions')
          .update({
            submission_type: 'file',
            submission_url: null,
            submission_text: null,
            is_late: isLate,
          })
          .eq('assignment_id', selected.id)
          .eq('student_id', profile.id)
      } else if (activeSubmitTab === 'link') {
        const url = String(f.get('submission_url') || '').trim()
        if (!url) {
          throw new Error('Silakan masukkan tautan proyek Anda.')
        }
        setStatusNote('Menyimpan tautan proyek...')

        // Hapus berkas lama di storage jika sebelumnya santri pernah mengunggah file
        if (existingSub?.file_path) {
          await supabase.storage.from('submissions').remove([existingSub.file_path]).catch(() => {})
        }

        const payload = {
          assignment_id: selected.id,
          student_id: profile.id,
          file_path: '',
          file_name: url,
          note: note || null,
          submission_type: 'link',
          submission_url: url,
          submission_text: null,
          is_late: isLate,
          status: 'submitted',
          submitted_at: nowIso,
        }

        if (existingSub) {
          const { error: updErr } = await supabase
            .from('submissions')
            .update(payload)
            .eq('id', existingSub.id)
          if (updErr) throw updErr
        } else {
          const { error: insErr } = await supabase.from('submissions').insert(payload)
          if (insErr) throw insErr
        }
      } else {
        const codeText = String(f.get('submission_text') || '').trim()
        if (!codeText) {
          throw new Error('Silakan tulis jawaban teks atau potongan kode program.')
        }
        setStatusNote('Menyimpan jawaban kode/teks...')

        if (existingSub?.file_path) {
          await supabase.storage.from('submissions').remove([existingSub.file_path]).catch(() => {})
        }

        const lineCount = codeText.split(/\r?\n/).length
        const payload = {
          assignment_id: selected.id,
          student_id: profile.id,
          file_path: '',
          file_name: `Jawaban Teks/Kode (${lineCount} baris)`,
          note: note || null,
          submission_type: 'code',
          submission_url: null,
          submission_text: codeText,
          is_late: isLate,
          status: 'submitted',
          submitted_at: nowIso,
        }

        if (existingSub) {
          const { error: updErr } = await supabase
            .from('submissions')
            .update(payload)
            .eq('id', existingSub.id)
          if (updErr) throw updErr
        } else {
          const { error: insErr } = await supabase.from('submissions').insert(payload)
          if (insErr) throw insErr
        }
      }

      setSelected(null)
      reload()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal mengumpulkan tugas.')
    } finally {
      setBusy(false)
      setStatusNote('')
    }
  }

  const nowMs = Date.now()

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Manajemen Tugas' : 'Tugas Saya'}
        text={
          profile.role === 'teacher'
            ? 'Buat tugas (berkas, tautan proyek, atau kode), atur tenggat, dan pantau pengumpulan.'
            : 'Kerjakan tugas sesuai jenis jawaban dan tenggat yang ditentukan Guru.'
        }
        action={
          profile.role === 'teacher' ? (
            <button className="primary" onClick={() => setOpen(true)}>
              + Buat tugas
            </button>
          ) : undefined
        }
      />

      {items.length === 0 ? (
        <Empty text="Belum ada tugas." />
      ) : (
        <div className="list">
          {items.map((a) => {
            const own = typedSubmissions.find((s) => s.assignment_id === a.id)
            const isPastDue = a.due_at ? nowMs > new Date(a.due_at).getTime() : false
            const isLocked = isPastDue && a.allow_late === false
            const ownLate =
              own &&
              (own.is_late === true ||
                (a.due_at ? new Date(own.submitted_at).getTime() > new Date(a.due_at).getTime() : false))

            return (
              <article className="list-item" key={a.id}>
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
                    <span className="pill">{a.status}</span>
                    <span className="pill">{getModeLabel(a.submission_mode)}</span>
                    {isLocked && (
                      <span className="status pending" style={{ background: '#fee2e2', color: '#991b1b' }}>
                        🔒 Tenggat Ditutup
                      </span>
                    )}
                    {isPastDue && !isLocked && (
                      <span className="status pending">⏰ Lewat Tenggat</span>
                    )}
                  </div>
                  <h3>{a.title}</h3>
                  <p>{a.description}</p>
                  <small>
                    Tenggat {date(a.due_at)} · Nilai maksimal {a.maximum_score}
                    {a.file_name ? ` · Lampiran: ${a.file_name}` : ''}
                  </small>
                </div>

                <div className="actions">
                  {a.file_path && (
                    <button
                      type="button"
                      disabled={openingPdfId === a.id}
                      onClick={() => openAttachment(a)}
                    >
                      {openingPdfId === a.id ? 'Membuka...' : '📄 Soal PDF'}
                    </button>
                  )}

                  {profile.role === 'student' ? (
                    <>
                      <span className={`status ${own?.status || 'pending'}`}>
                        {own
                          ? `${own.status}${ownLate ? ' (terlambat)' : ' (tepat waktu)'}`
                          : 'belum dikumpulkan'}
                      </span>
                      <button
                        disabled={isLocked}
                        onClick={() => openSubmitModal(a)}
                      >
                        {isLocked ? 'Terkunci' : own ? 'Perbarui' : 'Kerjakan'}
                      </button>
                    </>
                  ) : (
                    <button className="danger" onClick={() => handleDelete(a)}>
                      Hapus
                    </button>
                  )}
                </div>
              </article>
            )
          })}
        </div>
      )}

      {open && (
        <Modal title="Buat tugas" onClose={() => !busy && setOpen(false)}>
          <form onSubmit={save}>
            <Field label="Judul">
              <input name="title" required />
            </Field>
            <Field label="Kelas penerima">
              <select name="classes" multiple required size={5}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <small>Tahan Ctrl untuk memilih beberapa kelas.</small>
            </Field>
            <Field label="Jenis Jawaban Santri">
              <select name="submission_mode" defaultValue="file">
                <option value="file">📎 Unggah Berkas (PDF / Foto / Dokumen — maks. 2 MB)</option>
                <option value="link">🔗 Tautan Proyek (Scratch / Replit / Colab / Drive — 0 KB Storage)</option>
                <option value="code">💻 Teks / Potongan Kode Program (0 KB Storage)</option>
                <option value="any">✨ Bebas (Santri pilih Berkas, Tautan, atau Kode)</option>
              </select>
            </Field>
            <Field label="Instruksi">
              <textarea name="description" required />
            </Field>
            <Field label="Lampiran Soal / LKPD PDF (Opsional, maks. 10 MB)">
              <input name="file" type="file" accept="application/pdf,.pdf" />
            </Field>
            <Field label="Tenggat">
              <input name="due" type="datetime-local" required />
            </Field>
            <Field label="Aturan Keterlambatan">
              <select name="allow_late" defaultValue="true">
                <option value="true">Izinkan pengumpulan terlambat (beri label Terlambat)</option>
                <option value="false">Kunci otomatis setelah tenggat berakhir</option>
              </select>
            </Field>
            <Field label="Nilai maksimal">
              <input name="score" type="number" min="1" max="100" defaultValue="100" required />
            </Field>
            {statusNote && (
              <p style={{ fontSize: '0.88rem', color: '#0f766e', marginTop: 0 }}>{statusNote}</p>
            )}
            <button className="primary full" disabled={busy}>
              {busy ? statusNote || 'Menyimpan...' : 'Terbitkan tugas'}
            </button>
          </form>
        </Modal>
      )}

      {selected && (
        <Modal title="Kumpulkan tugas" onClose={() => !busy && setSelected(null)}>
          <form onSubmit={submit}>
            <p style={{ marginTop: 0 }}>
              <b>{selected.title}</b>
            </p>

            {selected.file_path && (
              <p style={{ marginTop: 0 }}>
                <button
                  type="button"
                  disabled={openingPdfId === selected.id}
                  onClick={() => openAttachment(selected)}
                >
                  {openingPdfId === selected.id
                    ? 'Membuka lampiran...'
                    : `📄 Lihat Lampiran Soal (${selected.file_name || 'PDF'})`}
                </button>
              </p>
            )}

            {(selected.submission_mode || 'file') === 'any' && (
              <div
                style={{
                  display: 'flex',
                  flexWrap: 'wrap',
                  gap: '6px',
                  marginBottom: '12px',
                }}
              >
                <button
                  type="button"
                  className={activeSubmitTab === 'file' ? 'primary' : undefined}
                  onClick={() => setActiveSubmitTab('file')}
                >
                  📎 Unggah Berkas
                </button>
                <button
                  type="button"
                  className={activeSubmitTab === 'link' ? 'primary' : undefined}
                  onClick={() => setActiveSubmitTab('link')}
                >
                  🔗 Tautan Proyek
                </button>
                <button
                  type="button"
                  className={activeSubmitTab === 'code' ? 'primary' : undefined}
                  onClick={() => setActiveSubmitTab('code')}
                >
                  💻 Kode / Teks
                </button>
              </div>
            )}

            {activeSubmitTab === 'file' && (
              <Field label="Berkas jawaban (maks. 2 MB; foto kamera otomatis dikompres)">
                <input
                  name="file"
                  type="file"
                  accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.zip"
                  required
                />
              </Field>
            )}

            {activeSubmitTab === 'link' && (
              <Field label="Tautan Proyek (Scratch / Replit / Google Colab / Canva / Drive)">
                <input
                  name="submission_url"
                  type="url"
                  placeholder="https://..."
                  defaultValue={
                    typedSubmissions.find((s) => s.assignment_id === selected.id)
                      ?.submission_url || ''
                  }
                  required
                />
                <small>Pastikan tautan sudah diatur agar dapat diakses oleh Guru.</small>
              </Field>
            )}

            {activeSubmitTab === 'code' && (
              <Field label="Jawaban Teks atau Potongan Kode Program">
                <textarea
                  name="submission_text"
                  rows={8}
                  style={{ fontFamily: 'monospace', fontSize: '0.88rem' }}
                  placeholder="Tempelkan kode program (Python / HTML / C++) atau tulis jawaban Anda di sini..."
                  defaultValue={
                    typedSubmissions.find((s) => s.assignment_id === selected.id)
                      ?.submission_text || ''
                  }
                  required
                />
              </Field>
            )}

            <Field label="Catatan untuk Guru (Opsional)">
              <textarea name="note" />
            </Field>

            {statusNote && (
              <p style={{ fontSize: '0.88rem', color: '#0f766e', marginTop: 0 }}>{statusNote}</p>
            )}
            <button className="primary full" disabled={busy}>
              {busy ? statusNote || 'Mengunggah...' : 'Kumpulkan tugas'}
            </button>
          </form>
        </Modal>
      )}

      {pdfModal && (
        <Modal title={pdfModal.title} onClose={() => setPdfModal(null)}>
          <iframe className="pdf-viewer" src={pdfModal.url} />
          <a className="primary inline" href={pdfModal.url} target="_blank" rel="noreferrer">
            Buka / Unduh di Tab Baru
          </a>
        </Modal>
      )}
    </>
  )
}
