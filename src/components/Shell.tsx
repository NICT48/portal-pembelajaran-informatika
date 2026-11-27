import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'

const teacherNav = [
  { label: 'Beranda', icon: '🏠' },
  { label: 'Pengguna', icon: '👥' },
  { label: 'Kelas', icon: '🏫' },
  { label: 'Materi PDF', icon: '📚' },
  { label: 'Tugas', icon: '📝' },
  { label: 'Kuis', icon: '🎯' },
  { label: 'Pengumpulan', icon: '📥' },
  { label: 'Storage', icon: '💾' },
]

const studentNav = [
  { label: 'Beranda', icon: '🏠' },
  { label: 'Materi', icon: '📚' },
  { label: 'Tugas Saya', icon: '📝' },
  { label: 'Kuis', icon: '🎯' },
  { label: 'Pengumpulan Saya', icon: '📥' },
]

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
  const [dark, setDark] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false
    return window.localStorage.getItem('portal_theme') === 'dark'
  })

  useEffect(() => {
    if (typeof document === 'undefined') return
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    window.localStorage.setItem('portal_theme', dark ? 'dark' : 'light')
  }, [dark])

  const nav = profile.role === 'teacher' ? teacherNav : studentNav

  return (
    <div className="shell">
      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} />}

      <aside className={open ? 'sidebar open' : 'sidebar'}>
        <div className="side-brand">
          <div className="logo small">&lt;/&gt;</div>
          <div>
            <b>Portal Informatika</b>
            <small>Ilmu • Adab • Teknologi</small>
          </div>
        </div>

        <nav>
          {nav.map((item) => {
            const count = badges[item.label] || 0
            return (
              <button
                key={item.label}
                type="button"
                className={page === item.label ? 'active' : ''}
                onClick={() => {
                  setPage(item.label)
                  setOpen(false)
                }}
              >
                <span className="nav-left">
                  <span className="nav-ico" aria-hidden="true">
                    {item.icon}
                  </span>
                  <span>{item.label}</span>
                </span>
                {count > 0 && (
                  <span className="nav-badge" title={`${count} item menunggu tindakan`}>
                    {count}
                  </span>
                )}
              </button>
            )
          })}
        </nav>

        <button type="button" className="logout" onClick={() => supabase.auth.signOut()}>
          🚪 Keluar Akun
        </button>
      </aside>

      <main className="main">
        <header>
          <div className="header-left">
            <button
              type="button"
              className="menu"
              onClick={() => setOpen(!open)}
              aria-label="Buka menu navigasi"
            >
              ☰
            </button>
            <div>
              <small>
                {profile.role === 'teacher'
                  ? 'Dashboard Guru Informatika'
                  : profile.classes?.name || 'Portal Santri'}
              </small>
              <b>{page}</b>
            </div>
          </div>

          <div className="header-right">
            <button
              type="button"
              className="theme-toggle"
              onClick={() => setDark((prev) => !prev)}
              title={dark ? 'Beralih ke Mode Terang' : 'Beralih ke Mode Gelap'}
              aria-label="Ubah tema tampilan"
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
