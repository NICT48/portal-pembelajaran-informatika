import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

const teacher = ['Beranda', 'Pengguna', 'Kelas', 'Materi PDF', 'Tugas', 'Kuis', 'Pengumpulan', 'Storage']
const student = ['Beranda', 'Materi', 'Tugas Saya', 'Kuis', 'Pengumpulan Saya']

const NAV_ICONS: Record<string, string> = {
  Beranda: '⌂',
  Pengguna: '👥',
  Kelas: '🏫',
  'Materi PDF': '📄',
  Materi: '📘',
  Tugas: '📝',
  'Tugas Saya': '📝',
  Kuis: '⚡',
  Pengumpulan: '📥',
  'Pengumpulan Saya': '📤',
  Storage: '🗄️',
}

export default function Shell({
  profile,
  page,
  setPage,
  badges = {},
  children,
}: {
  profile: Profile
  page: string
  setPage: (p: string) => void
  badges?: Record<string, number>
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const [dark, setDark] = useState(() => {
    if (typeof window === 'undefined') return false
    return localStorage.getItem('portal_theme') === 'dark'
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    localStorage.setItem('portal_theme', dark ? 'dark' : 'light')
  }, [dark])

  const nav = profile.role === 'teacher' ? teacher : student

  return (
    <div className="shell">
      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}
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
          {nav.map((n) => {
            const count = badges[n] ?? 0
            return (
              <button
                key={n}
                className={page === n ? 'active' : ''}
                onClick={() => {
                  setPage(n)
                  setOpen(false)
                }}
              >
                <span className="nav-left">
                  <span className="nav-ico" aria-hidden="true">
                    {NAV_ICONS[n] || '•'}
                  </span>
                  <span>{n}</span>
                </span>
                {count > 0 && <span className="nav-badge">{count}</span>}
              </button>
            )
          })}
        </nav>
        <button className="logout" onClick={() => supabase.auth.signOut()}>
          Keluar
        </button>
      </aside>
      <main className="main">
        <header>
          <div className="header-left">
            <button className="menu" onClick={() => setOpen(!open)} aria-label="Buka menu">
              ☰
            </button>
            <div>
              <small>
                {profile.role === 'teacher' ? 'Dashboard Guru' : profile.classes?.name || 'Santri'}
              </small>
              <b>{page}</b>
            </div>
          </div>
          <div className="header-right">
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setDark((d) => !d)}
              title={dark ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
            >
              {dark ? '☀️ Terang' : '🌙 Gelap'}
            </button>
            <div className="user-chip">
              <span>{profile.full_name.slice(0, 1).toUpperCase()}</span>
              <div>
                <b>{profile.full_name}</b>
                <small>{profile.role === 'teacher' ? 'Guru' : 'Santri'}</small>
              </div>
            </div>
          </div>
        </header>
        <section className="content">{children}</section>
      </main>
    </div>
  )
}
