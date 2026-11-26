import { useCallback, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase } from './lib/supabase'
import { getProfile, listAssignments, listClasses, listMaterials, listStudents, listSubmissions } from './lib/api'
import { getMyReadingProgress, type ReadingProgress } from './lib/readingProgress'
import type { Assignment, ClassRoom, Material, Profile, Submission } from './lib/types'
import AuthPage from './pages/AuthPage'
import Shell from './components/Shell'
import Dashboard from './pages/Dashboard'
import UsersPage from './pages/UsersPage'
import ClassesPage from './pages/ClassesPage'
import MaterialsPage from './pages/MaterialsPage'
import AssignmentsPage from './pages/AssignmentsPage'
import SubmissionsPage from './pages/SubmissionsPage'
import { Loader, Notice } from './components/UI'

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
      const [c, m, a, s] = await Promise.all([
        listClasses(),
        listMaterials(),
        listAssignments(),
        listSubmissions(),
      ])
      setClasses(c)
      setMaterials(m)
      setAssignments(a)
      setSubmissions(s)

      if (p.role === 'teacher') {
        setStudents(await listStudents())
        setReadingProgress([])
      } else {
        setStudents([])
        setReadingProgress(p.role === 'student' ? await getMyReadingProgress() : [])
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
      setPage={setPage}
    />
  )

  if (page === 'Pengguna' && profile.role === 'teacher') {
    content = <UsersPage students={students} classes={classes} reload={reload} />
  }
  if (page === 'Kelas' && profile.role === 'teacher') {
    content = <ClassesPage classes={classes} reload={reload} />
  }
  if (page === 'Materi PDF' || page === 'Materi') {
    content = (
      <MaterialsPage
        profile={profile}
        materials={materials}
        classes={classes}
        reload={reload}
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
        reload={reload}
      />
    )
  }
  if (page === 'Pengumpulan' || page === 'Pengumpulan Saya') {
    content = <SubmissionsPage profile={profile} submissions={submissions} reload={reload} />
  }

  return (
    <Shell profile={profile} page={page} setPage={setPage}>
      {error && <Notice text={error} />} {content}
    </Shell>
  )
}
