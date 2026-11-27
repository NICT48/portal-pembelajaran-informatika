import { useState } from 'react'
import type { Assignment, ClassRoom, Profile, Submission } from '../lib/types'
import { createAssignment, deleteAssignment, signedUrl, submitWork } from '../lib/api'
import { supabase } from '../lib/supabase'
import { date, Empty, Field, Modal, PageHead } from '../components/UI'

type AssignmentWithFile = Assignment & {
  file_path?: string | null
  file_name?: string | null
  file_size?: number | null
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

    // Isi latar putih agar gambar PNG transparan tidak menjadi hitam saat diubah ke JPEG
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
  const [selected, setSelected] = useState<AssignmentWithFile | null>(null)
  const [pdfModal, setPdfModal] = useState<{ title: string; url: string } | null>(null)
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusNote, setStatusNote] = useState('')

  const items = assignments as AssignmentWithFile[]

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

      // Catat ID tugas lama milik guru untuk mendeteksi ID tugas yang baru dibuat
      const beforeRes = uploadedPath
        ? await supabase.from('assignments').select('id').eq('teacher_id', profile.id)
        : null
      const beforeIds = new Set((beforeRes?.data || []).map((r) => String(r.id)))

      await createAssignment({
        title,
        description,
        due_at,
        maximum_score,
        classIds,
        teacherId: profile.id,
      })

      if (uploadedPath && attachment) {
        const afterRes = await supabase
          .from('assignments')
          .select('id, title')
          .eq('teacher_id', profile.id)

        const createdRow =
          (afterRes.data || []).find((r) => !beforeIds.has(String(r.id))) ||
          (afterRes.data || []).find((r) => r.title === title)

        if (createdRow) {
          const { error: updateErr } = await supabase
            .from('assignments')
            .update({
              file_path: uploadedPath,
              file_name: attachment.name,
              file_size: attachment.size,
            })
            .eq('id', createdRow.id)

          if (updateErr) {
            throw new Error(
              'Tugas terbit, tetapi metadata lampiran gagal disimpan. Pastikan skrip SQL Tahap 4 sudah dijalankan.'
            )
          }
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

  async function openAttachment(a: AssignmentWithFile) {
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

  async function handleDelete(a: AssignmentWithFile) {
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
      const f = new FormData(e.currentTarget)
      const rawFile = f.get('file') as File
      const note = String(f.get('note') || '')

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

      setSelected(null)
      reload()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal mengumpulkan tugas.')
    } finally {
      setBusy(false)
      setStatusNote('')
    }
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Manajemen Tugas' : 'Tugas Saya'}
        text={
          profile.role === 'teacher'
            ? 'Buat tugas, lampirkan soal PDF opsional, dan pantau pengumpulan.'
            : 'Unduh lampiran soal (jika ada) dan kerjakan tugas sesuai tenggat.'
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
            const own = submissions.find((s) => s.assignment_id === a.id)
            return (
              <article className="list-item" key={a.id}>
                <div>
                  <span className="pill">{a.status}</span>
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
                        {own?.status || 'belum dikumpulkan'}
                      </span>
                      <button onClick={() => setSelected(a)}>
                        {own ? 'Perbarui' : 'Kerjakan'}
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
              <select name="classes" multiple required size={6}>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
              <small>Tahan Ctrl untuk memilih beberapa kelas.</small>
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
            <p>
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
            <Field label="Berkas jawaban (maks. 2 MB; foto kamera otomatis dikompres)">
              <input
                name="file"
                type="file"
                accept=".pdf,.doc,.docx,.ppt,.pptx,.xls,.xlsx,.jpg,.jpeg,.png,.webp,.zip"
                required
              />
            </Field>
            <Field label="Catatan untuk Guru">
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
