import { useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Profile } from '../lib/types'
import PortalGuideModal from './PortalGuideModal'
import ScrollToTopButton from './ScrollToTopButton'

interface NavGroup {
  label: string
  items: string[]
}

const teacherGroups: NavGroup[] = [
  { label: 'Utama', items: ['Beranda', 'Agenda'] },
  { label: 'Pembelajaran', items: ['Kelas', 'Materi PDF'] },
  { label: 'Evaluasi', items: ['Tugas', 'Kuis', 'Pengumpulan', 'Rekap Nilai'] },
  { label: 'Sistem', items: ['Pengguna', 'Storage'] },
]

const studentGroups: NavGroup[] = [
  { label: 'Utama', items: ['Beranda', 'Agenda'] },
  { label: 'Pembelajaran', items: ['Materi'] },
  { label: 'Evaluasi', items: ['Tugas Saya', 'Kuis', 'Pengumpulan Saya', 'Nilai Saya'] },
]

function NavIcon({ name }: { name: string }) {
  switch (name) {
    case 'Agenda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="5" width="17" height="15.5" rx="2.5" />
          <path d="M8 3.2v3.6" />
          <path d="M16 3.2v3.6" />
          <path d="M3.5 9.8h17" />
        </svg>
      )

    case 'Beranda':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5.5 8.8V19a1.5 1.5 0 0 0 1.5 1.5h10A1.5 1.5 0 0 0 18.5 19V8.8" />
          <path d="M10 20.5v-5.5l-1.2-1.2" />
          <path d="M14 20.5v-5.5l1.2-1.2" />
          <circle cx="8.5" cy="13.2" r="1.15" />
          <circle cx="15.5" cy="13.2" r="1.15" />
        </svg>
      )

    case 'Materi':
    case 'Materi PDF':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 6.2C10.3 4.9 7.8 4.4 4.5 4.6A1.5 1.5 0 0 0 3 6.1v11.6a1.4 1.4 0 0 0 1.5 1.4c3.2-.2 5.7.3 7.5 1.6 1.8-1.3 4.3-1.8 7.5-1.6a1.4 1.4 0 0 0 1.5-1.4V6.1a1.5 1.5 0 0 0-1.5-1.5c-3.3-.2-5.8.3-7.5 1.6Z" />
          <path d="M12 6.2v14.5" />
          <path d="M6.2 9h3.1" />
          <path d="M6.2 12.2h3.1" />
          <path d="M14.8 9.2h2" />
          <path d="M14.8 12.4h2.5" />
          <circle cx="17.8" cy="9.2" r="1.05" />
          <circle cx="18.3" cy="12.4" r="1.05" />
        </svg>
      )

    case 'Tugas':
    case 'Tugas Saya':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M14 3.5H7A1.8 1.8 0 0 0 5.2 5.3v13.4A1.8 1.8 0 0 0 7 20.5h7.5" />
          <path d="M14 3.5 18.8 8.3V11" />
          <path d="M14 3.5v4.8h4.8" />
          <path d="M8.5 11.2h2.2l1.1 1.1" />
          <circle cx="12.6" cy="13.1" r="1.05" />
          <path d="M8.5 15.2h3" />
          <path d="m14.2 18.8 4.4-4.4a1.4 1.4 0 0 1 2 2l-4.4 4.4-2.7.7.7-2.7Z" />
        </svg>
      )

    case 'Kuis':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M7.2 8.2 3.2 12l4 3.8" />
          <path d="M16.8 8.2 20.8 12l-4 3.8" />
          <path d="M13 6.2 9.4 12.4h3.2L11 17.8l4.2-6.2h-3.1L13 6.2Z" />
        </svg>
      )

    case 'Nilai Saya':
    case 'Rekap Nilai':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 19.5h16" />
          <rect x="6" y="11" width="3" height="6.5" rx="0.8" />
          <rect x="10.5" y="7" width="3" height="10.5" rx="0.8" />
          <rect x="15" y="4.5" width="3" height="13" rx="0.8" />
        </svg>
      )

    case 'Pengumpulan Saya':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 14.5v3.2A2.3 2.3 0 0 0 6.3 20h11.4a2.3 2.3 0 0 0 2.3-2.3v-3.2" />
          <path d="M4 15.5h4.3l1.2 1.6h5l1.2-1.6H20" />
          <path d="M12 13.5V5.2" />
          <path d="m8.6 8.4 3.4-3.4 3.4 3.4" />
          <circle cx="12" cy="3.6" r="1.1" />
        </svg>
      )

    case 'Pengumpulan':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4 14.5v3.2A2.3 2.3 0 0 0 6.3 20h11.4a2.3 2.3 0 0 0 2.3-2.3v-3.2" />
          <path d="M4 15.5h4.3l1.2 1.6h5l1.2-1.6H20" />
          <path d="M12 4.8v8.4" />
          <path d="m8.6 10 3.4 3.4 3.4-3.4" />
          <circle cx="12" cy="3.4" r="1.1" />
        </svg>
      )

    case 'Pengguna':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="9.5" cy="8.2" r="3.2" />
          <path d="M3.8 19.2c.6-3.1 2.9-4.9 5.7-4.9s5.1 1.8 5.7 4.9" />
          <path d="M16.5 8.5h2.2" />
          <path d="M16.5 12h1.6l1.3 1.3" />
          <circle cx="19.8" cy="8.5" r="1.1" />
          <circle cx="20.1" cy="14" r="1.1" />
        </svg>
      )

    case 'Kelas':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <rect x="3.5" y="4.5" width="17" height="11.5" rx="2" />
          <path d="M8 20h8" />
          <path d="M12 16v4" />
          <path d="M8 9.2h4.2" />
          <path d="M8 12.2h6.2" />
          <circle cx="15.8" cy="9.2" r="1.15" />
        </svg>
      )

    case 'Storage':
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <path d="M4.5 7.5 6.8 4.5h10.4l2.3 3" />
          <rect x="4" y="7.5" width="16" height="12" rx="2.2" />
          <path d="M9.5 12h5" />
          <circle cx="16.4" cy="15.8" r="1.1" />
          <path d="M7.5 15.8h6.2" />
        </svg>
      )

    default:
      return (
        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
          <circle cx="12" cy="12" r="4" />
        </svg>
      )
  }
}

function LogoutIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M13.5 4.5H7.2A2.2 2.2 0 0 0 5 6.7v10.6a2.2 2.2 0 0 0 2.2 2.2h6.3" />
      <path d="M10.5 12h9" />
      <path d="m16.5 8.8 3.2 3.2-3.2 3.2" />
    </svg>
  )
}

function SunIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2.5v2.2M12 19.3v2.2M4.9 4.9l1.6 1.6M17.5 17.5l1.6 1.6M2.5 12h2.2M19.3 12h2.2M4.9 19.1l1.6-1.6M17.5 6.5l1.6-1.6" />
    </svg>
  )
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d="M20.2 14.6A8.5 8.5 0 0 1 9.4 3.8a8.5 8.5 0 1 0 10.8 10.8Z" />
    </svg>
  )
}

function MenuIcon() {
  return (
    <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
      <path d="M4 7h16M4 12h16M4 17h12" />
    </svg>
  )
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
  const [guideOpen, setGuideOpen] = useState(false)
  const [dark, setDark] = useState(() => {
    if (typeof window === 'undefined') return false
    try {
      return window.localStorage.getItem('portal_theme') === 'dark'
    } catch {
      return false
    }
  })

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dark ? 'dark' : 'light')
    try {
      window.localStorage.setItem('portal_theme', dark ? 'dark' : 'light')
    } catch {
      // Abaikan bila penyimpanan lokal diblokir atau penuh
    }
  }, [dark])

  useEffect(() => {
    if (!open) return
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false)
      }
    }
    window.addEventListener('keydown', handleKeyDown)
    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [open])

  const navGroups = profile.role === 'teacher' ? teacherGroups : studentGroups

  return (
    <div className="shell">
      {open && <div className="sidebar-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />}
      <aside className={open ? 'sidebar open' : 'sidebar'} aria-label="Navigasi Utama">
        <div className="side-brand">
          <div className="logo small">
            <img src="/logo-icon.png" alt="Logo Informatika Learning Portal" />
          </div>
          <div>
            <b>Informatika</b>
            <small>Learning Portal</small>
          </div>
        </div>
        <nav>
          {navGroups.map((group) => (
            <div className="nav-group" key={group.label}>
              <div className="nav-group-label">{group.label}</div>
              <div className="nav-group-items">
                {group.items.map((n) => {
                  const count = badges[n] ?? 0
                  const isActive = page === n
                  return (
                    <button
                      type="button"
                      key={n}
                      className={isActive ? 'active' : ''}
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => {
                        setPage(n)
                        setOpen(false)
                      }}
                    >
                      <span className="nav-left">
                        <span className="nav-ico" aria-hidden="true">
                          <NavIcon name={n} />
                        </span>
                        <span>{n}</span>
                      </span>
                      {count > 0 && (
                        <span
                          className="nav-badge"
                          aria-label={`${count} item memerlukan perhatian`}
                        >
                          {count}
                        </span>
                      )}
                    </button>
                  )
                })}
              </div>
            </div>
          ))}
        </nav>
        <button
          type="button"
          className="guide-btn"
          onClick={() => {
            setOpen(false)
            setGuideOpen(true)
          }}
        >
          <span className="logout-ico" aria-hidden="true">
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
              <circle cx="12" cy="12" r="9" />
              <path d="M9.6 9.3a2.5 2.5 0 0 1 4.7.9c0 1.6-2.3 2-2.3 3.4" />
              <path d="M12 17h.01" />
            </svg>
          </span>
          <span>Panduan</span>
        </button>
        <button type="button" className="logout" onClick={() => supabase.auth.signOut()}>
          <span className="logout-ico" aria-hidden="true">
            <LogoutIcon />
          </span>
          <span>Keluar</span>
        </button>
      </aside>
      <main className="main">
        <header>
          <div className="header-left">
            <button
              type="button"
              className="menu"
              onClick={() => setOpen((prev) => !prev)}
              aria-label={open ? 'Tutup menu' : 'Buka menu'}
              aria-expanded={open}
            >
              <MenuIcon />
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
              <span className="theme-ico" aria-hidden="true">
                {dark ? <SunIcon /> : <MoonIcon />}
              </span>
              <span>{dark ? 'Terang' : 'Gelap'}</span>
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
      {guideOpen && <PortalGuideModal role={profile.role} onClose={() => setGuideOpen(false)} />}
      <ScrollToTopButton />
    </div>
  )
}
