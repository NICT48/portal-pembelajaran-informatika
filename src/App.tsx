import { Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react'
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
import AuthPage from './pages/AuthPage'
import Shell from './components/Shell'
import Dashboard from './pages/Dashboard'
import { Loader, Notice } from './components/UI'

// Code Splitting: halaman berat hanya diunduh saat menu dibuka
const UsersPage = lazy(() => import('./pages/UsersPage'))
const ClassesPage = lazy(() => import('./pages/ClassesPage'))
const MaterialsPage = lazy(() => import('./pages/MaterialsPage'))
const AssignmentsPage = lazy(() => import('./pages/AssignmentsPage'))
const SubmissionsPage = lazy(() => import('./pages/SubmissionsPage'))
const StoragePage = lazy(() => import('./pages/StoragePage'))

export default function App() {
  const [session, setSession] = useState<Session | null>(null)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [page, setPage] = useState('Beranda')
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [classes, setClasses] = useState<ClassRoom[]>([])
  const [students, setStudents] = useState<Profile[]>([])
  const [materials, setMaterials] = useState<Material[]>([])
  const [assignments, setAssignments] = useState<Assignment[]>([])
  const [submissions, setSubmissions] = useState<Submission[]>([])
  const [readingProgress, setReadingProgress] = useState<ReadingProgress[]>([])

  const currentPageRef = useRef(page)
  useEffect(() => {
    currentPageRef.current = page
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

  // Pembaruan data parsial (Granular Reload) agar tidak menarik ulang semua tabel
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
      const p = await getProfile(session.user.id)
      if (p.status !== 'active') {
        await supabase.auth.signOut()
        throw new Error(
          p.status === 'pending'
            ? 'Akun menunggu persetujuan Guru.'
            : 'Akun dinonaktifkan. Hubungi Guru.'
        )
      }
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
      setLoading(false)
    })
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])

  useEffect(() => {
    if (session) {
      reload()
    } else {
      setProfile(null)
      setReadingProgress([])
      setPage('Beranda')
      setLoading(false)
    }
  }, [session, reload])

  if (loading && !profile) return <Loader />
  if (!session) return <AuthPage />
  if (error && !profile) {
    return (
      <main className="fatal">
        <Notice text={error} />
        <button className="primary" onClick={() => supabase.auth.signOut()}>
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
  if (page === 'Pengumpulan' || page === 'Pengumpulan Saya') {
    content = (
      <SubmissionsPage
        profile={profile}
        submissions={submissions}
        reload={reloadSubmissions}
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
    <Shell profile={profile} page={page} setPage={navigateTo}>
      {error && <Notice text={error} />}
      <Suspense fallback={<Loader />}>{content}</Suspense>
    </Shell>
  )
}
