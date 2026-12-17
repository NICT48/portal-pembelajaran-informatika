import { useState } from 'react'
import type { Assignment, ClassRoom, Profile, Submission, SubmissionMode } from '../lib/types'
import { createAssignment, deleteAssignment, signedUrl, submitWork } from '../lib/api'
import { supabase } from '../lib/supabase'
import { date, isSafeHttpUrl } from '../lib/format'
import { Empty, Field, Modal, PageHead } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'
import ClassSelector from '../components/ClassSelector'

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
  const { toastSuccess, toastError } = useToast()
  const [open, setOpen] = useState(false)
  const [selectedClassIds, setSelectedClassIds] = useState<string[]>([])
  const [selected, setSelected] = useState<Assignment | null>(null)
  const [activeSubmitTab, setActiveSubmitTab] = useState<'file' | 'link' | 'code'>('file')
  const [pdfModal, setPdfModal] = useState<{ title: string; url: string } | null>(null)
  const [openingPdfId, setOpeningPdfId] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [statusNote, setStatusNote] = useState('')
  const [deleteTarget, setDeleteTarget] = useState<Assignment | null>(null)

  function openSubmitModal(a: Assignment) {
    const mode = a.submission_mode || 'file'
    if (mode === 'link') setActiveSubmitTab('link')
    else if (mode === 'code') setActiveSubmitTab('code')
    else setActiveSubmitTab('file')
    setSelected(a)
  }

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return

    if (selectedClassIds.length === 0) {
      toastError('Pilih minimal satu kelas penerima tugas.')
      return
    }

    setBusy(true)
    setStatusNote('')

    let uploadedPath: string | null = null

    try {
      const f = new FormData(e.currentTarget)
      const title = String(f.get('title') || '').trim()
      const description = String(f.get('description') || '').trim()
      const dueRaw = String(f.get('due') || '')
      const due_at = dueRaw ? new Date(dueRaw).toISOString() : ''
      const maximum_score = Number(f.get('score'))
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

      await createAssignment({
        title,
        description,
        due_at,
        maximum_score,
        classIds: selectedClassIds,
        teacherId: profile.id,
        submission_mode,
        allow_late,
        file_path: uploadedPath,
        file_name: attachment?.name ?? null,
        file_size: attachment?.size ?? null,
      })

      setOpen(false)
      setSelectedClassIds([])
      toastSuccess(`Tugas "${title}" berhasil diterbitkan.`)
      reload()
    } catch (err) {
      if (uploadedPath) {
        await supabase.storage.from('materials').remove([uploadedPath]).catch(() => {})
      }
      toastError(err instanceof Error ? err.message : 'Gagal membuat tugas.')
    } finally {
      setBusy(false)
      setStatusNote('')
    }
  }

  async function openAttachment(a: Assignment) {
    if (!a.file_path || openingPdfId) return
    setOpeningPdfId(a.id)
    try {
      const url = await signedUrl('materials', a.file_path)
      setPdfModal({ title: a.file_name || `Lampiran: ${a.title}`, url })
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal membuka lampiran soal PDF.')
    } finally {
      setOpeningPdfId(null)
    }
  }

  async function confirmDeleteAssignment() {
    if (!deleteTarget) return
    const target = deleteTarget
    setDeleteTarget(null)
    try {
      if (target.file_path) {
        await supabase.storage.from('materials').remove([target.file_path]).catch(() => {})
      }
      await deleteAssignment(target.id)
      toastSuccess(`Tugas "${target.title}" dihapus.`)
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal menghapus tugas.')
    }
  }

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!selected || busy) return
    setBusy(true)
    setStatusNote('')

    try {
      const nowMs = Date.now()
      const isLate = selected.due_at ? nowMs > new Date(selected.due_at).getTime() : false

      if (isLate && selected.allow_late === false) {
        throw new Error('Maaf, tenggat pengumpulan tugas ini sudah ditutup oleh Guru.')
      }

      const f = new FormData(e.currentTarget)
      const note = String(f.get('note') || '').trim()
      const existingSub = submissions.find((s) => s.assignment_id === selected.id)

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
          submissionType: 'file',
          file: finalFile,
          existingFilePath: existingSub?.file_path,
          existingSubmissionId: existingSub?.id,
          isLate,
          note,
        })
      } else if (activeSubmitTab === 'link') {
        const url = String(f.get('submission_url') || '').trim()
        if (!url || !isSafeHttpUrl(url)) {
          throw new Error('Masukkan tautan proyek yang valid (diawali http:// atau https://).')
        }
        setStatusNote('Menyimpan tautan proyek...')

        await submitWork({
          assignment: selected,
          studentId: profile.id,
          submissionType: 'link',
          submissionUrl: url,
          existingFilePath: existingSub?.file_path,
          existingSubmissionId: existingSub?.id,
          isLate,
          note,
        })
      } else {
        const codeText = String(f.get('submission_text') || '').trim()
        if (!codeText) {
          throw new Error('Silakan tulis jawaban teks atau potongan kode program.')
        }
        setStatusNote('Menyimpan jawaban kode/teks...')

        await submitWork({
          assignment: selected,
          studentId: profile.id,
          submissionType: 'code',
          submissionText: codeText,
          existingFilePath: existingSub?.file_path,
          existingSubmissionId: existingSub?.id,
          isLate,
          note,
        })
      }

      setSelected(null)
      toastSuccess('Tugas berhasil dikumpulkan!')
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal mengumpulkan tugas.')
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
            <button
              type="button"
              className="primary"
              onClick={() => {
                setSelectedClassIds(classes.length === 1 ? [classes[0].id] : [])
                setOpen(true)
              }}
            >
              + Buat tugas
            </button>
          ) : undefined
        }
      />

      {assignments.length === 0 ? (
        <Empty text="Belum ada tugas." />
      ) : (
        <div className="list">
          {assignments.map((a) => {
            const own = submissions.find((s) => s.assignment_id === a.id)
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
                        type="button"
                        disabled={isLocked}
                        onClick={() => openSubmitModal(a)}
                      >
                        {isLocked ? 'Terkunci' : own ? 'Perbarui' : 'Kerjakan'}
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="danger"
                      onClick={() => setDeleteTarget(a)}
                    >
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
              <input name="title" placeholder="Contoh: Praktik Algoritma Dasar" required />
            </Field>
            <ClassSelector
              label="Kelas penerima"
              classes={classes}
              selectedIds={selectedClassIds}
              onChange={setSelectedClassIds}
            />
            <Field label="Jenis Jawaban Santri">
              <select name="submission_mode" defaultValue="file">
                <option value="file">📎 Unggah Berkas (PDF / Foto / Dokumen — maks. 2 MB)</option>
                <option value="link">🔗 Tautan Proyek (Scratch / Replit / Colab / Drive — 0 KB Storage)</option>
                <option value="code">💻 Teks / Potongan Kode Program (0 KB Storage)</option>
                <option value="any">✨ Bebas (Santri pilih Berkas, Tautan, atau Kode)</option>
              </select>
            </Field>
            <Field label="Instruksi">
              <textarea name="description" placeholder="Jelaskan langkah pengerjaan tugas..." required />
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
                    submissions.find((s) => s.assignment_id === selected.id)?.submission_url || ''
                  }
                  required
                />
                <small>Pastikan tautan diawali https:// dan sudah diatur agar dapat diakses Guru.</small>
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
                    submissions.find((s) => s.assignment_id === selected.id)?.submission_text || ''
                  }
                  required
                />
              </Field>
            )}

            <Field label="Catatan untuk Guru (Opsional)">
              <textarea name="note" placeholder="Catatan singkat untuk guru..." />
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
          <a className="primary inline" href={pdfModal.url} target="_blank" rel="noopener noreferrer">
            Buka / Unduh di Tab Baru
          </a>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Hapus Tugas"
        message={`Hapus permanen tugas "${deleteTarget?.title || ''}" beserta seluruh pengumpulannya?`}
        confirmText="Hapus"
        danger
        onConfirm={confirmDeleteAssignment}
        onCancel={() => setDeleteTarget(null)}
      />
    </>
  )
}

