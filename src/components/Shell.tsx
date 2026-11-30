import { useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

const teacher = ['Beranda', 'Pengguna', 'Kelas', 'Materi PDF', 'Tugas', 'Kuis', 'Pengumpulan', 'Storage']
const student = ['Beranda', 'Materi', 'Tugas Saya', 'Kuis', 'Pengumpulan Saya']

export default function Shell({
  profile,
  page,
  setPage,
  children,
}: {
  profile: Profile
  page: string
  setPage: (p: string) => void
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const nav = profile.role === 'teacher' ? teacher : student

  return (
    <div className="shell">
      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <div className="side-brand">
          <div className="logo small">
            <img src="/logo-icon.png" alt="Logo Informatika Learning Portal" />
          </div>
          <div>
            <b>Informatika</b>
            <small>Belajar • Berlatih • Berkembang</small>
          </div>
        </div>
        <nav>
          {nav.map((n) => (
            <button
              key={n}
              className={page === n ? 'active' : ''}
              onClick={() => {
                setPage(n)
                setOpen(false)
              }}
            >
              {n}
            </button>
          ))}
        </nav>
        <button className="logout" onClick={() => supabase.auth.signOut()}>
          Keluar
        </button>
      </aside>
      <main className="main">
        <header>
          <button className="menu" onClick={() => setOpen(!open)}>
            ☰
          </button>
          <div>
            <small>{profile.role === 'teacher' ? 'Dashboard Guru' : profile.classes?.name || 'Santri'}</small>
            <b>{page}</b>
          </div>
          <div className="user-chip">
            <span>{profile.full_name.slice(0, 1)}</span>
            <div>
              <b>{profile.full_name}</b>
              <small>{profile.role === 'teacher' ? 'Guru' : 'Santri'}</small>
            </div>
          </div>
        </header>
        <section className="content">{children}</section>
      </main>
    </div>
  )
}
