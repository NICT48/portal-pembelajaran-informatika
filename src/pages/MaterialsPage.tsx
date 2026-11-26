import { useState } from 'react'
import type { ClassRoom, Material, Profile } from '../lib/types'
import { createMaterial, deleteMaterial, signedUrl } from '../lib/api'
import { Empty, Field, Modal, PageHead, fmt } from '../components/UI'
import ReadingStatusBadge from '../components/ReadingStatusBadge'
import MaterialPdfReader from '../components/MaterialPdfReader'
import type { ReadingProgress } from '../lib/readingProgress'

export default function MaterialsPage({
  profile,
  materials,
  classes,
  reload,
  readingProgress = [],
  onReadingProgressChanged = () => {},
}: {
  profile: Profile
  materials: Material[]
  classes: ClassRoom[]
  reload: () => void
  readingProgress?: ReadingProgress[]
  onReadingProgressChanged?: (item: ReadingProgress) => void
}) {
  const [open, setOpen] = useState(false)
  const [viewer, setViewer] = useState<{ material: Material; url: string } | null>(null)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    setBusy(true)
    try {
      const f = new FormData(e.currentTarget)
      await createMaterial({
        title: String(f.get('title')),
        chapter: String(f.get('chapter')),
        description: String(f.get('description')),
        classIds: f.getAll('classes').map(String),
        file: f.get('file') as File,
        teacherId: profile.id,
      })
      setOpen(false)
      reload()
    } finally {
      setBusy(false)
    }
  }

  async function view(m: Material) {
    if (m.file_path) {
      setViewer({ material: m, url: await signedUrl('materials', m.file_path) })
    }
  }

  return (
    <>
      <PageHead
        title={profile.role === 'teacher' ? 'Materi PDF' : 'Materi Pembelajaran'}
        text={
          profile.role === 'teacher'
            ? 'Unggah PDF dan tentukan kelas penerima.'
            : 'Baca materi yang ditujukan untuk kelas Anda.'
        }
        action={
          profile.role === 'teacher' ? (
            <button className="primary" onClick={() => setOpen(true)}>
              + Unggah PDF
            </button>
          ) : undefined
        }
      />

      {materials.length === 0 ? (
        <Empty text="Belum ada materi untuk kelas ini." />
      ) : (
        <div className="card-grid">
          {materials.map((m) => (
            <article className="card" key={m.id}>
              <div className="pdf-icon">PDF</div>
              <span className="pill">{m.chapter || 'Materi'}</span>
              {profile.role === 'student' && (
                <ReadingStatusBadge
                  progress={readingProgress.find((item) => item.material_id === m.id)}
                />
              )}
              <h3>{m.title}</h3>
              <p>{m.description}</p>
              <small>
                {m.file_name} · {m.file_size ? fmt(Math.round(m.file_size / 1024)) + ' KB' : '-'}
              </small>
              <div className="actions">
                <button onClick={() => view(m)}>
                  {profile.role === 'student' ? 'Baca Materi' : 'Pratinjau'}
                </button>
                {profile.role === 'teacher' && (
                  <button
                    className="danger"
                    onClick={async () => {
                      if (confirm('Hapus materi ini?')) {
                        await deleteMaterial(m)
                        reload()
                      }
                    }}
                  >
                    Hapus
                  </button>
                )}
              </div>
            </article>
          ))}
        </div>
      )}

      {open && (
        <Modal title="Unggah materi PDF" onClose={() => setOpen(false)}>
          <form onSubmit={save}>
            <Field label="Judul">
              <input name="title" required />
            </Field>
            <Field label="Bab atau topik">
              <input name="chapter" required />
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
            <Field label="Deskripsi">
              <textarea name="description" />
            </Field>
            <Field label="Berkas PDF, maksimal 10 MB">
              <input name="file" type="file" accept="application/pdf,.pdf" required />
            </Field>
            <button className="primary full" disabled={busy}>
              {busy ? 'Mengunggah...' : 'Unggah materi'}
            </button>
          </form>
        </Modal>
      )}

      {viewer && profile.role === 'student' && (
        <MaterialPdfReader
          materialId={viewer.material.id}
          title={viewer.material.title}
          url={viewer.url}
          initialProgress={readingProgress.find((item) => item.material_id === viewer.material.id)}
          onProgressChanged={onReadingProgressChanged}
          onClose={() => setViewer(null)}
        />
      )}

      {viewer && profile.role !== 'student' && (
        <Modal title={viewer.material.title} onClose={() => setViewer(null)}>
          <iframe className="pdf-viewer" src={viewer.url} />
          <a className="primary inline" href={viewer.url} target="_blank" rel="noreferrer">
            Buka di tab baru
          </a>
        </Modal>
      )}
    </>
  )
}
