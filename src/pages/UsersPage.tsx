import { useMemo, useState } from 'react'
import type { ClassRoom, Profile } from '../lib/types'
import { updateStudent } from '../lib/api'
import { supabase } from '../lib/supabase'
import { Empty, Field, Modal, PageHead } from '../components/UI'
import { ConfirmDialog } from '../components/Toast'
import { useToast } from '../components/toastContext'

function generateStrongStudentPassword(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghjkmnpqrstuvwxyz23456789'
  const buf = new Uint32Array(10)
  crypto.getRandomValues(buf)
  let out = ''
  for (let i = 0; i < buf.length; i++) {
    out += chars[buf[i] % chars.length]
  }
  return out
}

export default function UsersPage({
  students,
  classes,
  reload,
}: {
  students: Profile[]
  classes: ClassRoom[]
  reload: () => void
}) {
  const { toastSuccess, toastError } = useToast()
  const [q, setQ] = useState('')
  const [filter, setFilter] = useState('')
  const [statusFilter, setStatusFilter] = useState('')
  const [busyId, setBusyId] = useState<string | null>(null)
  const [bulkBusy, setBulkBusy] = useState(false)
  const [selectedIds, setSelectedIds] = useState<string[]>([])
  const [bulkClassId, setBulkClassId] = useState('')
  const [actionStudentId, setActionStudentId] = useState<string | null>(null)

  const [confirmState, setConfirmState] = useState<{
    title: string
    message: string
    confirmText?: string
    danger?: boolean
    onConfirm: () => void
  } | null>(null)

  // State modal ubah nama santri
  const [editingStudent, setEditingStudent] = useState<Profile | null>(null)
  const [newName, setNewName] = useState('')
  const [savingName, setSavingName] = useState(false)
  const [editError, setEditError] = useState('')

  // State modal atur ulang kata sandi langsung oleh Guru
  const [resettingStudent, setResettingStudent] = useState<Profile | null>(null)
  const [newStudentPassword, setNewStudentPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [savingPassword, setSavingPassword] = useState(false)
  const [resetError, setResetError] = useState('')

  const list = useMemo(
    () =>
      students.filter((s) => {
        const matchQuery = (s.full_name + ' ' + s.email).toLowerCase().includes(q.toLowerCase())
        const matchClass =
          !filter ||
          (filter === '__unassigned__' ? !s.class_id : s.class_id === filter)
        const matchStatus = !statusFilter || s.status === statusFilter
        return matchQuery && matchClass && matchStatus
      }),
    [students, q, filter, statusFilter]
  )

  const selectedSet = useMemo(() => new Set(selectedIds), [selectedIds])
  const allVisibleSelected = list.length > 0 && list.every((s) => selectedSet.has(s.id))
  const actionStudent = useMemo(
    () => (actionStudentId ? students.find((s) => s.id === actionStudentId) || null : null),
    [actionStudentId, students]
  )

  function toggleSelectAll() {
    if (allVisibleSelected) {
      const visibleIds = new Set(list.map((s) => s.id))
      setSelectedIds((prev) => prev.filter((id) => !visibleIds.has(id)))
    } else {
      const merged = new Set([...selectedIds, ...list.map((s) => s.id)])
      setSelectedIds(Array.from(merged))
    }
  }

  function toggleSelectOne(id: string) {
    setSelectedIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id]
    )
  }

  function handleBulkStatus(targetStatus: 'active' | 'inactive') {
    if (bulkBusy || selectedIds.length === 0) return
    const label = targetStatus === 'active' ? 'mengaktifkan' : 'menonaktifkan'
    setConfirmState({
      title: targetStatus === 'active' ? 'Aktifkan Akun Massal' : 'Nonaktifkan Akun Massal',
      message: `Yakin ingin ${label} ${selectedIds.length} akun santri terpilih sekaligus?`,
      confirmText: targetStatus === 'active' ? 'Aktifkan' : 'Nonaktifkan',
      danger: targetStatus === 'inactive',
      onConfirm: async () => {
        setConfirmState(null)
        setBulkBusy(true)
        try {
          const { error } = await supabase
            .from('profiles')
            .update({ status: targetStatus })
            .in('id', selectedIds)
          if (error) throw error
          toastSuccess(`${selectedIds.length} akun santri berhasil diperbarui.`)
          setSelectedIds([])
          reload()
        } catch (err) {
          toastError(err instanceof Error ? err.message : 'Gagal memperbarui status massal.')
        } finally {
          setBulkBusy(false)
        }
      },
    })
  }

  function handleBulkMoveClass() {
    if (bulkBusy || selectedIds.length === 0) return
    if (!bulkClassId) {
      toastError('Pilih kelas tujuan terlebih dahulu pada menu pindah kelas massal.')
      return
    }

    const targetClass = bulkClassId === '__none__' ? null : bulkClassId
    const className =
      bulkClassId === '__none__'
        ? 'Belum ditentukan'
        : classes.find((c) => c.id === bulkClassId)?.name || 'kelas terpilih'

    setConfirmState({
      title: 'Pindahkan Kelas Massal',
      message: `Pindahkan ${selectedIds.length} santri terpilih ke kelas "${className}"?`,
      confirmText: 'Pindahkan',
      onConfirm: async () => {
        setConfirmState(null)
        setBulkBusy(true)
        try {
          const { error } = await supabase
            .from('profiles')
            .update({ class_id: targetClass })
            .in('id', selectedIds)
          if (error) throw error
          toastSuccess(`${selectedIds.length} santri berhasil dipindahkan ke ${className}.`)
          setSelectedIds([])
          setBulkClassId('')
          reload()
        } catch (err) {
          toastError(err instanceof Error ? err.message : 'Gagal memindahkan kelas secara massal.')
        } finally {
          setBulkBusy(false)
        }
      },
    })
  }

  async function handleCopyEmail(email: string) {
    try {
      await navigator.clipboard.writeText(email)
      toastSuccess('Email akun disalin ke clipboard.')
    } catch {
      toastError('Browser membatasi akses clipboard.')
    }
  }

  function statusLabel(status: string) {
    if (status === 'active') return 'Aktif'
    if (status === 'pending') return 'Menunggu'
    if (status === 'inactive') return 'Nonaktif'
    return status
  }

  function openResetPasswordModal(s: Profile) {
    setResettingStudent(s)
    setNewStudentPassword('')
    setShowPassword(true)
    setResetError('')
  }

  function generateRandomPassword() {
    setNewStudentPassword(generateStrongStudentPassword())
    setShowPassword(true)
  }

  async function handleCopyPassword() {
    if (!newStudentPassword.trim()) return
    try {
      await navigator.clipboard.writeText(newStudentPassword.trim())
      toastSuccess('Kata sandi disalin ke clipboard.')
    } catch {
      toastError('Browser membatasi akses clipboard.')
    }
  }

  async function handleSaveStudentPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!resettingStudent || savingPassword) return

    const trimmed = newStudentPassword.trim()
    if (trimmed.length < 8) {
      setResetError('Kata sandi baru minimal harus 8 karakter.')
      return
    }

    setSavingPassword(true)
    setResetError('')
    try {
      const { error } = await supabase.rpc('teacher_reset_student_password', {
        p_student_id: resettingStudent.id,
        p_new_password: trimmed,
      })
      if (error) throw error

      const targetName = resettingStudent.full_name
      const targetEmail = resettingStudent.email
      setResettingStudent(null)
      setNewStudentPassword('')
      toastSuccess(`Kata sandi "${targetName}" (${targetEmail}) berhasil diubah.`)
    } catch (err) {
      setResetError(
        err instanceof Error
          ? err.message
          : 'Gagal mengatur ulang kata sandi. Pastikan skrip SQL teacher_reset_student_password sudah dijalankan di Supabase.'
      )
    } finally {
      setSavingPassword(false)
    }
  }

  async function change(s: Profile, key: 'status' | 'class_id', value: string | null) {
    if (busyId) return
    setBusyId(s.id)
    try {
      await updateStudent(s.id, { [key]: value } as Partial<Profile>)
      toastSuccess(`Data "${s.full_name}" diperbarui.`)
      reload()
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal memperbarui data santri.')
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
      toastSuccess(`Nama santri diperbarui menjadi "${trimmed}".`)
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

  function handleDeleteStudent(s: Profile) {
    if (busyId) return
    setConfirmState({
      title: 'Hapus Akun Santri Permanen',
      message: `Hapus permanen akun santri "${s.full_name}" (${s.email})?\n\nSeluruh berkas pengumpulan tugas di Storage, riwayat tugas, dan progres membaca santri ini juga akan dihapus.`,
      confirmText: 'Hapus Permanen',
      danger: true,
      onConfirm: async () => {
        setConfirmState(null)
        setBusyId(s.id)
        try {
          // 1. Ambil daftar berkas fisik milik santri di bucket submissions
          const { data: studentSubs } = await supabase
            .from('submissions')
            .select('file_path')
            .eq('student_id', s.id)

          const filePaths = (studentSubs || [])
            .map((row) => (row as { file_path?: string | null }).file_path?.trim() || '')
            .filter((p) => p.length > 0)

          // 2. Hapus akun santri di DB terlebih dahulu (cascade menghapus submissions & progres baca)
          //    sehingga bila RPC gagal, berkas tugas di Storage tidak terlanjur hilang.
          const { error } = await supabase.rpc('teacher_delete_student', {
            p_student_id: s.id,
          })
          if (error) throw error

          // 3. Setelah akun berhasil dihapus dari DB, bersihkan berkas fisik di Storage per batch maks 100
          if (filePaths.length > 0) {
            for (let i = 0; i < filePaths.length; i += 100) {
              const batch = filePaths.slice(i, i + 100)
              try {
                await supabase.storage.from('submissions').remove(batch)
              } catch {
                // Abaikan error Storage bila berkas sudah pernah dihapus manual
              }
            }
          }

          setSelectedIds((prev) => prev.filter((id) => id !== s.id))
          toastSuccess(
            filePaths.length > 0
              ? `Akun "${s.full_name}" dan ${filePaths.length} berkas tugas berhasil dihapus.`
              : `Akun "${s.full_name}" berhasil dihapus.`
          )
          reload()
        } catch (err) {
          toastError(
            err instanceof Error
              ? err.message
              : 'Gagal menghapus akun santri. Pastikan skrip SQL sudah dijalankan di Supabase.'
          )
        } finally {
          setBusyId(null)
        }
      },
    })
  }

  return (
    <>
      <PageHead
        title="Manajemen Pengguna"
        text="Setujui akun secara massal, tentukan kelas, atur ulang kata sandi secara langsung, dan kelola akun Santri."
      />

      <div className="filters">
        <input
          placeholder="Cari nama atau email..."
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
        <select value={filter} onChange={(e) => setFilter(e.target.value)}>
          <option value="">Semua kelas</option>
          <option value="__unassigned__">Belum ditentukan kelas</option>
          {classes.map((c) => (
            <option value={c.id} key={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)}>
          <option value="">Semua status</option>
          <option value="pending">Menunggu ACC</option>
          <option value="active">Aktif</option>
          <option value="inactive">Nonaktif</option>
        </select>
      </div>

      {/* Bilah Aksi Massal */}
      {selectedIds.length > 0 && (
        <div className="users-bulk-bar">
          <b className="users-bulk-count">
            ✓ {selectedIds.length} santri dipilih
          </b>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '8px', alignItems: 'center' }}>
            <button
              type="button"
              className="primary"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus('active')}
            >
              Aktifkan Massal
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => handleBulkStatus('inactive')}
            >
              Nonaktifkan Massal
            </button>
            <select
              value={bulkClassId}
              disabled={bulkBusy}
              onChange={(e) => setBulkClassId(e.target.value)}
              style={{ width: 'auto' }}
            >
              <option value="">-- Pilih kelas tujuan --</option>
              <option value="__none__">Kosongkan kelas</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
            </select>
            <button
              type="button"
              disabled={bulkBusy || !bulkClassId}
              onClick={handleBulkMoveClass}
            >
              Pindahkan Kelas
            </button>
            <button
              type="button"
              disabled={bulkBusy}
              onClick={() => setSelectedIds([])}
            >
              Batal
            </button>
          </div>
        </div>
      )}

      {list.length === 0 ? (
        <Empty text="Tidak ada Santri yang cocok." />
      ) : (
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th style={{ width: '36px' }}>
                  <input
                    type="checkbox"
                    checked={allVisibleSelected}
                    onChange={toggleSelectAll}
                    title="Pilih semua santri yang tampil"
                    style={{ width: 'auto' }}
                  />
                </th>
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
                const isChecked = selectedSet.has(s.id)
                return (
                  <tr
                    key={s.id}
                    style={{ background: isChecked ? 'var(--accent-subtle)' : undefined }}
                  >
                    <td>
                      <input
                        type="checkbox"
                        checked={isChecked}
                        onChange={() => toggleSelectOne(s.id)}
                        style={{ width: 'auto' }}
                      />
                    </td>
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
                      <span className={`status ${s.status}`}>
                        {statusLabel(s.status)}
                      </span>
                    </td>
                    <td>
                      <button
                        type="button"
                        className="small-button user-action-trigger"
                        disabled={isBusy}
                        onClick={() => setActionStudentId(s.id)}
                        title={`Kelola akun ${s.full_name}`}
                      >
                        {isBusy ? 'Memproses...' : 'Aksi ▾'}
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {actionStudent && (
        <Modal
          title="Aksi Akun Pengguna"
          onClose={() => setActionStudentId(null)}
        >
          <div className="user-action-panel">
            <div className="user-action-head">
              <span className="user-action-avatar">
                {(actionStudent.full_name || 'S').slice(0, 1).toUpperCase()}
              </span>
              <div className="user-action-meta">
                <b>{actionStudent.full_name}</b>
                <small>{actionStudent.email}</small>
              </div>
              <span className={`status ${actionStudent.status}`}>
                {statusLabel(actionStudent.status)}
              </span>
            </div>

            <div className="user-action-class-row">
              <span>Kelas Akun</span>
              <select
                disabled={busyId === actionStudent.id}
                value={actionStudent.class_id || ''}
                onChange={(e) => change(actionStudent, 'class_id', e.target.value || null)}
              >
                <option value="">Belum ditentukan</option>
                {classes.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name} ({c.code})
                  </option>
                ))}
              </select>
            </div>

            <div className="user-action-list">
              <button
                type="button"
                className="user-action-item"
                disabled={busyId === actionStudent.id}
                onClick={() => {
                  const target = actionStudent
                  setActionStudentId(null)
                  openEditModal(target)
                }}
              >
                <span>Ubah Nama Lengkap</span>
                <small>Perbarui identitas akun</small>
              </button>

              <button
                type="button"
                className="user-action-item"
                disabled={busyId === actionStudent.id}
                onClick={() => {
                  const target = actionStudent
                  setActionStudentId(null)
                  openResetPasswordModal(target)
                }}
              >
                <span>Atur Ulang Kata Sandi</span>
                <small>Tetapkan sandi baru langsung</small>
              </button>

              <button
                type="button"
                className={`user-action-item ${actionStudent.status === 'active' ? '' : 'accent'}`}
                disabled={busyId === actionStudent.id}
                onClick={() => {
                  const nextStatus = actionStudent.status === 'active' ? 'inactive' : 'active'
                  change(actionStudent, 'status', nextStatus)
                }}
              >
                <span>
                  {actionStudent.status === 'active'
                    ? 'Nonaktifkan Akun'
                    : actionStudent.status === 'pending'
                      ? 'Setujui & Aktifkan Akun'
                      : 'Aktifkan Kembali Akun'}
                </span>
                <small>
                  {actionStudent.status === 'active'
                    ? 'Batasi akses masuk sementara'
                    : 'Izinkan santri masuk ke portal'}
                </small>
              </button>

              <button
                type="button"
                className="user-action-item"
                onClick={() => handleCopyEmail(actionStudent.email)}
              >
                <span>Salin Email Akun</span>
                <small>{actionStudent.email}</small>
              </button>

              <button
                type="button"
                className="user-action-item danger"
                disabled={busyId === actionStudent.id}
                onClick={() => {
                  const target = actionStudent
                  setActionStudentId(null)
                  handleDeleteStudent(target)
                }}
              >
                <span>Hapus Akun Permanen</span>
                <small>Hapus akun beserta berkas & riwayat</small>
              </button>
            </div>

            <button
              type="button"
              className="user-action-back-btn"
              onClick={() => setActionStudentId(null)}
            >
              ← Kembali
            </button>
          </div>
        </Modal>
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
              <p className="notice error" style={{ marginTop: 0 }}>{editError}</p>
            )}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="user-action-back-btn"
                style={{ width: 'auto', flexShrink: 0 }}
                disabled={savingName}
                onClick={() => {
                  const id = editingStudent.id
                  setEditingStudent(null)
                  setActionStudentId(id)
                }}
              >
                ← Kembali
              </button>
              <button className="primary full" disabled={savingName}>
                {savingName ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      {resettingStudent && (
        <Modal
          title="Atur Ulang Kata Sandi Santri"
          onClose={() => !savingPassword && setResettingStudent(null)}
        >
          <form onSubmit={handleSaveStudentPassword}>
            <Field label="Nama Santri">
              <input value={resettingStudent.full_name} disabled />
            </Field>
            <Field label="Email Login">
              <input value={resettingStudent.email} disabled />
            </Field>
            <Field label="Kata Sandi Baru (minimal 8 karakter)">
              <div style={{ display: 'flex', gap: '6px' }}>
                <input
                  type={showPassword ? 'text' : 'password'}
                  minLength={8}
                  value={newStudentPassword}
                  onChange={(e) => setNewStudentPassword(e.target.value)}
                  placeholder="Minimal 8 karakter..."
                  autoFocus
                  required
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  style={{ whiteSpace: 'nowrap' }}
                >
                  {showPassword ? 'Sembunyikan' : 'Lihat'}
                </button>
              </div>
              <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                <button
                  type="button"
                  className="small-button"
                  onClick={generateRandomPassword}
                >
                  Buat Sandi Acak (10 Karakter)
                </button>
                {newStudentPassword.trim().length >= 8 && (
                  <button
                    type="button"
                    className="small-button"
                    onClick={handleCopyPassword}
                  >
                    Salin Sandi
                  </button>
                )}
              </div>
            </Field>
            {resetError && (
              <p className="notice error" style={{ marginTop: 0 }}>{resetError}</p>
            )}
            <div style={{ display: 'flex', gap: '8px' }}>
              <button
                type="button"
                className="user-action-back-btn"
                style={{ width: 'auto', flexShrink: 0 }}
                disabled={savingPassword}
                onClick={() => {
                  const id = resettingStudent.id
                  setResettingStudent(null)
                  setActionStudentId(id)
                }}
              >
                ← Kembali
              </button>
              <button className="primary full" disabled={savingPassword}>
                {savingPassword ? 'Menyimpan Kata Sandi...' : 'Simpan Kata Sandi Baru'}
              </button>
            </div>
          </form>
        </Modal>
      )}

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmText={confirmState?.confirmText}
        danger={confirmState?.danger}
        onConfirm={() => confirmState?.onConfirm()}
        onCancel={() => setConfirmState(null)}
      />
    </>
  )
}

