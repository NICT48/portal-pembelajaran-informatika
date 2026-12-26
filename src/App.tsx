import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import SeoHead from './components/SeoHead'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import {
  getProfile,
  listAssignments,
  listClasses,
  listMaterials,
  listStudents,
  listSubmissions,
} from './lib/api'
import { getMyReadingProgress, type ReadingProgress } from './lib/readingProgress'
import type { Assignment, ClassRoom, Material, Profile, Submission } from './lib/types'
import AuthPage, { EXPECTED_ROLE_KEY } from './pages/AuthPage'
import Shell from './components/Shell'
import ErrorBoundary from './components/ErrorBoundary'
import Dashboard from './pages/Dashboard'
import { Field, Loader, Modal, Notice } from './components/UI'
import { ToastProvider } from './components/Toast'
import { useToast } from './components/toastContext'

// Code Splitting: halaman berat hanya diunduh saat menu dibuka
const UsersPage = lazy(() => import('./pages/UsersPage'))
const ClassesPage = lazy(() => import('./pages/ClassesPage'))
const MaterialsPage = lazy(() => import('./pages/MaterialsPage'))
const AssignmentsPage = lazy(() => import('./pages/AssignmentsPage'))
const QuizzesPage = lazy(() => import('./pages/QuizzesPage'))
const SubmissionsPage = lazy(() => import('./pages/SubmissionsPage'))
const StoragePage = lazy(() => import('./pages/StoragePage'))
const GradesSummaryPage = lazy(() => import('./pages/GradesSummaryPage'))
const MyGradesPage = lazy(() => import('./pages/MyGradesPage'))
const AgendaPage = lazy(() => import('./pages/AgendaPage'))

function PortalApp() {
  const { toastSuccess, toastError } = useToast()
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const ACTIVE_PAGE_KEY = 'portal_active_page'
  const [page, setPage] = useState(() => {
    if (typeof window !== 'undefined') {
      if (typeof window.history.state?.portalPage === 'string') {
        return window.history.state.portalPage
      }
      try {
        const saved = window.sessionStorage.getItem(ACTIVE_PAGE_KEY)
        if (saved) return saved
      } catch {
        // Abaikan jika sessionStorage dibatasi
      }
    }
    return 'Beranda'
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [authError, setAuthError] = useState('')
  const [classes, setClasses] = useState<ClassRoom[]>([])
  const [students, setStudents] = useState<Profile[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [readingProgress, setReadingProgress] = useState<ReadingProgress[]>([])

  // Modal atur ulang kata sandi setelah klik tautan recovery email
  const [recoveryOpen, setRecoveryOpen] = useState(false)
  const [newPassword, setNewPassword] = useState('')
  const [savingPassword, setSavingPassword] = useState(false)

  const currentPageRef = useRef(page)
  useEffect(() => {
    currentPageRef.current = page
    try {
      window.sessionStorage.setItem(ACTIVE_PAGE_KEY, page)
    } catch {
      // Abaikan
    }
  }, [page])

  // Sinkronisasi perpindahan menu dengan riwayat peramban (tombol Back Android)
  const navigateTo = useCallback((nextPage: string) => {
    const prevPage = currentPageRef.current
    if (nextPage === prevPage) return

    if (nextPage === 'Beranda') {
      if (typeof window !== 'undefined' && window.history.state?.portalPage) {
        window.history.back()
        return
      }
      setPage('Beranda')
      return
    }

    if (typeof window !== 'undefined') {
      if (prevPage === 'Beranda' && !window.history.state?.portalPage) {
        window.history.pushState({ portalPage: nextPage }, '')
      } else {
        window.history.replaceState({ portalPage: nextPage }, '')
      }
    }
    setPage(nextPage)
  }, [])

  useEffect(() => {
    function handlePopState(event: PopStateEvent) {
      const targetPage =
        typeof event.state?.portalPage === 'string' ? event.state.portalPage : 'Beranda'
      setPage(targetPage)
    }

    window.addEventListener('popstate', handlePopState)
    return () => window.removeEventListener('popstate', handlePopState)
  }, [])

  const reloadClasses = useCallback(async () => {
    try {
      setClasses(await listClasses())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat ulang data kelas.')
    }
  }, [])

  const reloadStudents = useCallback(async () => {
    try {
      setStudents(await listStudents())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat ulang data santri.')
    }
  }, [])

  const reloadMaterials = useCallback(async () => {
    try {
      setMaterials(await listMaterials())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat ulang data materi.')
    }
  }, [])

  const reloadAssignments = useCallback(async () => {
    try {
      setAssignments(await listAssignments())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat ulang data tugas.')
    }
  }, [])

  const reloadSubmissions = useCallback(async () => {
    try {
      setSubmissions(await listSubmissions())
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Gagal memuat ulang data pengumpulan.')
    }
  }, [])

  const reload = useCallback(async () => {
    if (!session) return
    setLoading(true)
    setError('')
    try {
      let expectedRole: string | null = null
      try {
        expectedRole = sessionStorage.getItem(EXPECTED_ROLE_KEY)
        sessionStorage.removeItem(EXPECTED_ROLE_KEY)
      } catch {
        // Abaikan
      }

      const p = await getProfile(session.user.id)

      if (expectedRole && p.role !== expectedRole) {
        await supabase.auth.signOut()
        setAuthError('Jenis akun tidak sesuai dengan tab yang dipilih.')
        setSession(null)
        setProfile(null)
        return
      }

      if (p.status !== 'active') {
        await supabase.auth.signOut()
        setAuthError(
          p.status === 'pending'
            ? 'Akun menunggu persetujuan Guru.'
            : 'Akun dinonaktifkan. Hubungi Guru.'
        )
        setSession(null)
        setProfile(null)
        return
      }

      setAuthError('')
      setProfile(p)

      if (p.role === 'teacher') {
        const [c, m, a, s, st] = await Promise.all([
          listClasses(),
          listMaterials(),
          listAssignments(),
          listSubmissions(),
          listStudents(),
        ])
        setClasses(c)
        setMaterials(m)
        setAssignments(a)
        setSubmissions(s)
        setStudents(st)
        setReadingProgress([])
      } else {
        const [c, m, a, s, rp] = await Promise.all([
          listClasses(),
          listMaterials(),
          listAssignments(),
          listSubmissions(),
          p.role === 'student' ? getMyReadingProgress() : Promise.resolve([]),
        ])
        setClasses(c)
        setMaterials(m)
        setAssignments(a)
        setSubmissions(s)
        setStudents([])
        setReadingProgress(rp)
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Data gagal dimuat.')
    } finally {
      setLoading(false)
    }
  }, [session])

  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session)
      if (!data.session) setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((event, s) => {
      setSession(s)
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryOpen(true)
      }
      if (event === 'SIGNED_OUT') {
        try {
          window.sessionStorage.removeItem(ACTIVE_PAGE_KEY)
        } catch {
          // Abaikan
        }
        setPage('Beranda')
      }
    })
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (session) {
      reload()
    } else {
      setProfile(null)
      setReadingProgress([])
      setLoading(false)
    }
  }, [session, reload])

  // Hitung badge notifikasi untuk Sidebar (Guru & Santri)
  const navBadges = useMemo<Record<string, number>>(() => {
    const badges: Record<string, number> = {}
    if (!profile) return badges
    if (profile.role === 'teacher') {
      badges.Pengguna = students.filter((s) => s.status === 'pending').length
      badges.Pengumpulan = submissions.filter(
        (sub) => sub.score === null || sub.score === undefined
      ).length
      return badges
    }

    const completedIds = new Set(
      readingProgress.filter((rp) => rp.status === 'completed').map((rp) => rp.material_id)
    )
    badges.Materi = materials.filter((m) => !completedIds.has(m.id)).length

    const submittedIds = new Set(submissions.map((sub) => sub.assignment_id))
    badges['Tugas Saya'] = assignments.filter((a) => (a.status === 'active' || !a.status) && !submittedIds.has(a.id)).length
    return badges
  }, [profile, students, submissions, materials, readingProgress, assignments])

  async function handleUpdateRecoveredPassword(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (savingPassword) return
    if (newPassword.trim().length < 8) {
      toastError('Kata sandi baru minimal 8 karakter.')
      return
    }
    setSavingPassword(true)
    try {
      const { error: updErr } = await supabase.auth.updateUser({
        password: newPassword.trim(),
      })
      if (updErr) throw updErr
      setRecoveryOpen(false)
      setNewPassword('')
      toastSuccess('Kata sandi baru berhasil disimpan!')
    } catch (err) {
      toastError(err instanceof Error ? err.message : 'Gagal memperbarui kata sandi.')
    } finally {
      setSavingPassword(false)
    }
  }

  if (!session && !loading) {
    return (
      <AuthPage
        initialError={authError}
        onClearInitialError={() => setAuthError('')}
      />
    )
  }
  if (loading && !profile) return <Loader />
  if (!session) {
    return (
      <AuthPage
        initialError={authError}
        onClearInitialError={() => setAuthError('')}
      />
    )
  }
  if (error && !profile) {
    return (
      <main className="fatal">
        <Notice text={error} />
        <button type="button" className="primary" onClick={() => supabase.auth.signOut()}>
          Kembali ke login
        </button>
      </main>
    )
  }
  if (!profile) return <Loader />

  let content = (
    <Dashboard
      profile={profile}
      classes={classes}
      materials={materials}
      assignments={assignments}
      submissions={submissions}
      readingProgress={readingProgress}
      setPage={navigateTo}
    />
  )

  if (page === 'Pengguna' && profile.role === 'teacher') {
    content = <UsersPage students={students} classes={classes} reload={reloadStudents} />
  }
  if (page === 'Kelas' && profile.role === 'teacher') {
    content = <ClassesPage classes={classes} reload={reloadClasses} />
  }
  if (page === 'Materi PDF' || page === 'Materi') {
    content = (
      <MaterialsPage
        profile={profile}
        materials={materials}
        classes={classes}
        reload={reloadMaterials}
        readingProgress={readingProgress}
        onReadingProgressChanged={(item) => {
          setReadingProgress((current) => {
            const exists = current.some((row) => row.material_id === item.material_id)
            return exists
              ? current.map((row) => (row.material_id === item.material_id ? item : row))
              : [...current, item]
          })
        }}
      />
    )
  }
  if (page === 'Tugas' || page === 'Tugas Saya') {
    content = (
      <AssignmentsPage
        profile={profile}
        assignments={assignments}
        classes={classes}
        submissions={submissions}
        reload={reloadAssignments}
      />
    )
  }
  if (page === 'Kuis') {
    content = <QuizzesPage profile={profile} classes={classes} />
  }
  if (page === 'Pengumpulan' || page === 'Pengumpulan Saya') {
    content = (
      <SubmissionsPage
        profile={profile}
        submissions={submissions}
        reload={reloadSubmissions}
      />
    )
  }
  if (page === 'Agenda') {
    content = (
      <AgendaPage
        profile={profile}
        assignments={assignments}
        submissions={submissions}
        onNavigate={navigateTo}
      />
    )
  }
  if (page === 'Nilai Saya' && profile.role === 'student') {
    content = (
      <MyGradesPage
        profile={profile}
        materials={materials}
        readingProgress={readingProgress}
        assignments={assignments}
        submissions={submissions}
      />
    )
  }
  if (page === 'Rekap Nilai' && profile.role === 'teacher') {
    content = (
      <GradesSummaryPage
        students={students}
        classes={classes}
        assignments={assignments}
        submissions={submissions}
      />
    )
  }
  if (page === 'Storage' && profile.role === 'teacher') {
    content = (
      <StoragePage
        profile={profile}
        materials={materials}
        assignments={assignments}
        submissions={submissions}
        reload={reload}
      />
    )
  }

  return (
    <>
      <SeoHead
        title={`${page} — Portal Pembelajaran Informatika`}
        robots="noindex, nofollow"
      />
      <Shell profile={profile} page={page} setPage={navigateTo} badges={navBadges}>
      {error && <Notice text={error} />}
      <ErrorBoundary resetKey={page}>
        <Suspense fallback={<Loader />}>{content}</Suspense>
      </ErrorBoundary>

      {recoveryOpen && (
        <Modal
          title="Buat Kata Sandi Baru"
          onClose={() => !savingPassword && setRecoveryOpen(false)}
        >
          <form onSubmit={handleUpdateRecoveredPassword}>
            <Field label="Kata Sandi Baru (minimal 8 karakter)">
              <input
                type="password"
                minLength={8}
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                placeholder="Masukkan kata sandi baru..."
                autoFocus
                required
              />
            </Field>
            <button className="primary full" disabled={savingPassword}>
              {savingPassword ? 'Menyimpan...' : 'Simpan Kata Sandi Baru'}
            </button>
          </form>
        </Modal>
      )}
    </Shell>
    </>
  )
}

export default function App() {
  return (
    <ToastProvider>
      <PortalApp />
    </ToastProvider>
  )
}

