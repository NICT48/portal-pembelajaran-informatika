import { useMemo, useState } from 'react'
import type { ClassRoom, Profile } from '../lib/types'
import { updateStudent } from '../lib/api'
import { supabase } from '../lib/supabase'
import { Empty, Field, Modal, PageHead } from '../components/UI'

export default function UsersPage({
  students,
  classes,
  reload,
}: {
  students: Profile[]
  classes: ClassRoom[]
  reload: () => void
}) {
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)

  // State modal ubah nama santri
  const [editingStudent, setEditingStudent] = useState<Profile | null>(null)
  const [newName, setNewName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [editError, setEditError] = useState('')

  const list = useMemo(
    () =>
      students.filter(
        (s) =>
          (s.full_name + ' ' + s.email).toLowerCase().includes(q.toLowerCase()) &&
          (!filter || s.class_id === filter)
      ),
    [students, q, filter]
  )

  async function change(s: Profile, key: 'status' | 'class_id', value: string | null) {
    if (busyId) return
    setBusyId(s.id)
    try {
      await updateStudent(s.id, { [key]: value } as Partial<Profile>)
      reload()
    } catch (err) {
      alert(err instanceof Error ? err.message : 'Gagal memperbarui data santri.')
    } finally {
      setBusyId(null)
    }
  }

  function openEditModal(s: Profile) {
    setEditingStudent(s)
    setNewName(s.full_name || '')
    setEditError('')
  }

  async function handleSaveName(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!editingStudent || savingName) return

    const trimmed = newName.trim()
    if (!trimmed) {
      setEditError('Nama santri tidak boleh kosong.')
      return
    }

    setSavingName(true)
    setEditError('')
    try {
      const { error } = await supabase.rpc('teacher_update_student_name', {
        p_student_id: editingStudent.id,
        p_full_name: trimmed,
      })
      if (error) throw error
      setEditingStudent(null)
      reload()
    } catch (err) {
      setEditError(
        err instanceof Error
          ? err.message
          : 'Gagal mengubah nama santri. Pastikan skrip SQL sudah dijalankan di Supabase.'
      )
    } finally {
      setSavingName(false)
    }
  }

  async function handleDeleteStudent(s: Profile) {
    if (busyId) return
    const ok = confirm(
      `Hapus permanen akun santri "${s.full_name}" (${s.email})?

Seluruh riwayat pengumpulan tugas dan progres membaca santri ini juga akan dihapus.`
    )
    if (!ok) return

    setBusyId(s.id)
    try {
      const { error } = await supabase.rpc('teacher_delete_student', {
        p_student_id: s.id,
      })
      if (error) throw error
      reload()
    } catch (err) {
      alert(
        err instanceof Error
          ? err.message
          : 'Gagal menghapus akun santri. Pastikan skrip SQL sudah dijalankan di Supabase.'
      )
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      <PageHead
        title="Manajemen Pengguna"
        text="Setujui akun, tentukan kelas, ubah nama, dan kelola akun Santri."
      />

      <div className="filters">
        <input
          placeholder="Cari nama atau email..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Semua kelas</option>
          {classes.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      {list.length === 0 ? (
        <Empty text="Tidak ada Santri yang cocok." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Nama</th>
                <th>Email</th>
                <th>Kelas</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {list.map((s) => {
                const isBusy = busyId === s.id
                return (
                  <tr key={s.id}>
                    <td>
                      <b>{s.full_name}</b>
                    </td>
                    <td>{s.email}</td>
                    <td>
                      <select
                        disabled={isBusy}
                        value={s.class_id || ''}
                        onChange={(e) => change(s, 'class_id', e.target.value || null)}
                      >
                        <option value="">Belum ditentukan</option>
                        {classes.map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.code}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td>
                      <span className={`status ${s.status}`}>{s.status}</span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
                        <button
                          type="button"
                          className="small-button"
                          disabled={isBusy}
                          onClick={() => openEditModal(s)}
                        >
                          Ubah Nama
                        </button>
                        <button
                          type="button"
                          className="small-button"
                          disabled={isBusy}
                          onClick={() =>
                            change(s, 'status', s.status === 'active' ? 'inactive' : 'active')
                          }
                        >
                          {s.status === 'active' ? 'Nonaktifkan' : 'Aktifkan'}
                        </button>
                        <button
                          type="button"
                          className="small-button danger"
                          disabled={isBusy}
                          onClick={() => handleDeleteStudent(s)}
                        >
                          {isBusy ? 'Memproses...' : 'Hapus'}
                        </button>
                      </div>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {editingStudent && (
        <Modal title="Ubah Nama Santri" onClose={() => setEditingStudent(null)}>
          <form onSubmit={handleSaveName}>
            <Field label="Email Akun">
              <input value={editingStudent.email} disabled />
            </Field>
            <Field label="Nama Lengkap Santri">
              <input
                value={newName}
                onChange={(e) => setNewName(e.target.value)}
                placeholder="Masukkan nama lengkap santri"
                autoFocus
                required
              />
            </Field>
            {editError && (
              <p style={{ color: '#b91c1c', fontSize: '0.88rem', marginTop: 0 }}>{editError}</p>
            )}
            <button className="primary full" disabled={savingName}>
              {savingName ? 'Menyimpan...' : 'Simpan Perubahan'}
            </button>
          </form>
        </Modal>
      )}
    </>
  )
}
