import type { Assignment, ClassRoom, Material, Profile, Submission } from '../lib/types'

export default function Dashboard({
  profile,
  classes,
  materials,
  assignments,
  submissions,
  setPage,
}: {
  profile: Profile
  classes: ClassRoom[]
  materials: Material[]
  assignments: Assignment[]
  submissions: Submission[]
  setPage: (p: string) => void
}) {
  const teacher = profile.role === 'teacher'
  const pending = submissions.filter((s) => s.status !== 'graded').length
  const unsubmitted = assignments.filter(
    (a) => !submissions.some((s) => s.assignment_id === a.id)
  ).length

  const stats = teacher
    ? [
        [classes.length, 'Kelas aktif'],
        [materials.length, 'Materi'],
        [assignments.length, 'Tugas'],
        [pending, 'Belum dinilai'],
      ]
    : [
        [materials.length, 'Materi'],
        [assignments.length, 'Tugas aktif'],
        [unsubmitted, 'Belum dikumpulkan'],
        [submissions.filter((s) => s.status === 'graded').length, 'Sudah dinilai'],
      ]

  return (
    <>
      <div className="hero">
        <span className="pill">INFORMATIKA VII–XII</span>
        <h1>
          {teacher
            ? 'Kelola pembelajaran sebagai amanah ilmu.'
            : `Assalamu’alaikum, ${profile.full_name.split(' ')[0]}!`}
        </h1>
        <p>
          {teacher
            ? 'Kelola kelas, materi, tugas, pengumpulan, nilai, dan kapasitas storage secara terarah.'
            : 'Belajarlah dengan niat baik, disiplin, dan penuh tanggung jawab.'}
        </p>
        <blockquote>“Ya Tuhanku, tambahkanlah kepadaku ilmu.” — QS. Taha: 114</blockquote>
      </div>

      <div className="stat-grid">
        {stats.map(([v, l]) => (
          <div className="stat" key={String(l)}>
            <b>{v}</b>
            <span>{l}</span>
          </div>
        ))}
      </div>

      {teacher && (
        <div className="quick">
          <h2>Aksi cepat</h2>
          <div>
            {[
              ['Kelas', 'Tambah kelas'],
              ['Materi PDF', 'Unggah PDF'],
              ['Tugas', 'Buat tugas'],
              ['Pengumpulan', 'Periksa tugas'],
              ['Storage', 'Kelola storage'],
            ].map(([p, l]) => (
              <button key={p} onClick={() => setPage(p)}>
                {l}
                <span>→</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </>
  )
}
