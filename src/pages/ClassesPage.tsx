import { useState } from 'react'
import type { ClassRoom } from '../lib/types'
import { createClass } from '../lib/api'
import { Field, Modal, PageHead } from '../components/UI'
import { useToast } from '../components/toastContext'

export default function ClassesPage({
  classes,
  reload,
}: {
  classes: ClassRoom[]
  reload: () => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [open, setOpen] = useState(false)
  const [busy, setBusy] = useState(false)

  async function save(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    try {
      const f = new FormData(e.currentTarget)
      const name = String(f.get('name') || '').trim()
      const code = String(f.get('code') || '').trim().toUpperCase()
      const level_id = String(f.get('level') || '')
      const description = String(f.get('description') || '').trim()

      await createClass({
        name,
        code,
        level_id,
        subject: 'Informatika',
        description,
        status: 'active',
      })
      setOpen(false)
      toastSuccess(`Kelas "${name}" berhasil ditambahkan.`)
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal menambahkan kelas.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <PageHead
        title="Kelas Informatika"
        text="Kelola kelas VII sampai XII."
        action={
          <button type="button" className="primary" onClick={() => setOpen(true)}>
            + Tambah kelas
          </button>
        }
      />

      <div className="card-grid">
        {classes.map((c) => (
          <article className="card" key={c.id}>
            <span className="pill">{c.grade_levels?.name || c.code}</span>
            <h3>{c.name}</h3>
            <p>{c.description || 'Kelas mata pelajaran Informatika.'}</p>
            <small>
              Kode: {c.code} · {c.status === 'active' ? 'Aktif' : c.status}
            </small>
          </article>
        ))}
      </div>

      {open && (
        <Modal title="Tambah kelas" onClose={() => !busy && setOpen(false)}>
          <form onSubmit={save}>
            <Field label="Nama kelas">
              <input name="name" placeholder="Informatika VII C" required />
            </Field>
            <Field label="Tingkat">
              <select name="level" required>
                {['VII', 'VIII', 'IX', 'X', 'XI', 'XII'].map((x) => (
                  <option key={x} value={x}>
                    {x}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="Kode unik">
              <input name="code" placeholder="VII C" required />
            </Field>
            <Field label="Deskripsi">
              <textarea name="description" placeholder="Deskripsi singkat kelas..." />
            </Field>
            <button className="primary full" disabled={busy}>
              {busy ? 'Menyimpan...' : 'Simpan kelas'}
            </button>
          </form>
        </Modal>
      )}
    </>
  )
}

