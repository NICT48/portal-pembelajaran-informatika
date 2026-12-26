import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { sortClassesByGrade } from '../lib/format'
import { Field, Notice } from '../components/UI'
import type { ClassRoom } from '../lib/types'
import SeoHead from '../components/SeoHead'
import { AUTHOR_NAME, BRAND_NAME, DEFAULT_DESCRIPTION, DEFAULT_TITLE, PORTAL_FAQS, SITE_URL } from '../lib/seoData'

export const EXPECTED_ROLE_KEY = 'portal_expected_role'

export default function AuthPage({
  initialError = '',
  onClearInitialError,
}: {
  initialError?: string
  onClearInitialError?: () => void
}) {
  const [mode, setMode] = useState<'login' | 'register' | 'forgot'>('login')
  const [role, setRole] = useState<'student' | 'teacher'>('student')
  const [classes, setClasses] = useState<ClassRoom[]>([])
  const [error, setError] = useState('')
  const [successMsg, setSuccessMsg] = useState('')
  const [busy, setBusy] = useState(false)
  const [show, setShow] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)

  useEffect(() => {
    supabase
      .from('classes')
      .select('*,grade_levels(*)')
      .eq('status', 'active')
      .then(({ data }) => {
        setClasses(sortClassesByGrade((data || []) as ClassRoom[]))
      })
  }, [])

  const activeError = error || initialError

  function clearFeedback() {
    setError('')
    setSuccessMsg('')
    onClearInitialError?.()
  }

  async function login(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    clearFeedback()

    const f = new FormData(e.currentTarget)
    const email = String(f.get('email') || '').trim()
    const password = String(f.get('password') || '')

    try {
      sessionStorage.setItem(EXPECTED_ROLE_KEY, role)
    } catch {
      // Abaikan jika sessionStorage dibatasi
    }

    try {
      const { data, error: authErr } = await supabase.auth.signInWithPassword({
        email,
        password,
      })

      if (authErr || !data.user) {
        try {
          sessionStorage.removeItem(EXPECTED_ROLE_KEY)
        } catch {
          // Abaikan
        }
        setError(authErr?.message || 'Gagal masuk ke portal.')
        return
      }
    } catch (err) {
      try {
        sessionStorage.removeItem(EXPECTED_ROLE_KEY)
      } catch {
        // Abaikan
      }
      setError(err instanceof Error ? err.message : 'Gagal masuk ke portal.')
    } finally {
      setBusy(false)
    }
  }

  async function register(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    clearFeedback()

    try {
      const f = new FormData(e.currentTarget)
      const fullName = String(f.get('name') || '').trim()
      const email = String(f.get('email') || '').trim()
      const classId = String(f.get('class_id') || '')
      const password = String(f.get('password') || '')
      const confirm = String(f.get('confirm') || '')

      if (fullName.length < 3) {
        setError('Nama lengkap minimal 3 karakter.')
        return
      }
      if (!classId) {
        setError('Silakan pilih kelas terlebih dahulu.')
        return
      }
      if (password.length < 8) {
        setError('Kata sandi minimal 8 karakter.')
        return
      }
      if (password !== confirm) {
        setError('Konfirmasi kata sandi tidak sama.')
        return
      }

      const { error: signUpErr } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: {
            full_name: fullName,
            class_id: classId,
          },
        },
      })

      if (signUpErr) {
        setError(signUpErr.message)
      } else {
        setMode('login')
        setRole('student')
        setSuccessMsg(
          'Pendaftaran berhasil. Jika konfirmasi email aktif, periksa kotak masuk. Akun menunggu persetujuan Guru.'
        )
      }
    } finally {
      setBusy(false)
    }
  }

  async function requestPasswordReset(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (busy) return
    setBusy(true)
    clearFeedback()
    try {
      const f = new FormData(e.currentTarget)
      const email = String(f.get('email') || '').trim()
      if (!email) {
        setError('Masukkan email akun Anda.')
        return
      }
      const { error: resetErr } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: window.location.origin,
      })
      if (resetErr) {
        setError(resetErr.message)
      } else {
        setSuccessMsg(
          'Jika email terdaftar, tautan atur ulang kata sandi telah dikirim ke kotak masuk Anda.'
        )
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal mengirim tautan reset kata sandi.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="auth-shell">
      <SeoHead
        title={DEFAULT_TITLE}
        description={DEFAULT_DESCRIPTION}
        canonical={SITE_URL}
        robots="index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1"
      />
      <main className="auth-page">
      <section className="auth-art" aria-label="Pengantar Portal">
        <div className="geometry" aria-label="NICTH-COM">
          <img src="/nicth-com-logo.webp" alt="Logo NICTH-COM pengembang Portal Pembelajaran Informatika" className="geometry-logo" width={36} height={36} decoding="async" />
        </div>
        <div>
          <p className="auth-hero-title">
            Teknologi, ilmu, dan adab dalam satu ruang belajar.
          </p>
          <p>
            Portal materi, tugas, pengumpulan, penilaian, dan umpan balik untuk Guru serta Santri.
          </p>
        </div>
        <div className="verse">“Ya Tuhanku, tambahkanlah kepadaku ilmu.” — QS. Taha: 114</div>
      </section>

      <section className="auth-panel">
        <div className="auth-card">
          <div className="logo">
            <img src="/logo-icon.webp" alt="Logo Portal Pembelajaran Informatika" width={64} height={64} fetchPriority="high" decoding="async" />
          </div>
          <div className="basmalah">بِسْمِ اللَّهِ الرَّحْمَنِ الرَّحِيم</div>
          <h1>Portal Pembelajaran Informatika</h1>
          <p>Teknologi untuk ilmu yang bermanfaat</p>

          {activeError && <Notice text={activeError} type="error" />}
          {successMsg && <Notice text={successMsg} type="success" />}

          {mode === 'login' ? (
            <>
              <div className="tabs" role="tablist" aria-label="Pilih peran masuk">
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'student'}
                  className={role === 'student' ? 'active' : ''}
                  onClick={() => {
                    setRole('student')
                    clearFeedback()
                  }}
                >
                  Santri
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={role === 'teacher'}
                  className={role === 'teacher' ? 'active' : ''}
                  onClick={() => {
                    setRole('teacher')
                    clearFeedback()
                  }}
                >
                  Guru
                </button>
              </div>

              <form onSubmit={login}>
                <Field label="Email">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder={role === 'teacher' ? 'guru@sekolah.id' : 'nama@sekolah.id'}
                    required
                  />
                </Field>
                <Field label="Kata sandi">
                  <div className="password">
                    <input
                      name="password"
                      type={show ? 'text' : 'password'}
                      autoComplete="current-password"
                      placeholder="Masukkan kata sandi"
                      required
                    />
                    <button type="button" onClick={() => setShow((prev) => !prev)}>
                      {show ? 'Sembunyikan' : 'Lihat'}
                    </button>
                  </div>
                </Field>
                <button className="primary full" disabled={busy}>
                  {busy ? 'Memproses...' : 'Masuk ke Portal'}
                </button>
              </form>

              <button
                type="button"
                className="link full"
                onClick={() => {
                  setMode('forgot')
                  clearFeedback()
                }}
              >
                Lupa kata sandi?
              </button>

              {role === 'student' ? (
                <button
                  type="button"
                  className="link full"
                  onClick={() => {
                    setMode('register')
                    clearFeedback()
                  }}
                >
                  Belum punya akun? Daftar sebagai Santri
                </button>
              ) : (
                <p className="auth-hint">
                  Akun Guru diaktifkan oleh administrator sekolah.
                </p>
              )}
            </>
          ) : mode === 'forgot' ? (
            <>
              <form onSubmit={requestPasswordReset}>
                <Field label="Email akun">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="nama@sekolah.id"
                    required
                  />
                </Field>
                <button className="primary full" disabled={busy}>
                  {busy ? 'Mengirim...' : 'Kirim Tautan Reset Sandi'}
                </button>
              </form>
              <button
                type="button"
                className="link full"
                onClick={() => {
                  setMode('login')
                  clearFeedback()
                }}
              >
                Kembali ke halaman masuk
              </button>
            </>
          ) : (
            <>
              <form onSubmit={register}>
                <Field label="Nama lengkap">
                  <input
                    name="name"
                    type="text"
                    minLength={3}
                    autoComplete="name"
                    placeholder="Contoh: Ahmad Fadli"
                    required
                  />
                </Field>
                <Field label="Email">
                  <input
                    name="email"
                    type="email"
                    autoComplete="email"
                    placeholder="nama@sekolah.id"
                    required
                  />
                </Field>
                <Field label="Kelas">
                  <select name="class_id" required defaultValue="">
                    <option value="">Pilih kelas</option>
                    {classes.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field label="Kata sandi">
                  <div className="password">
                    <input
                      name="password"
                      type={show ? 'text' : 'password'}
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Minimal 8 karakter"
                      required
                    />
                    <button type="button" onClick={() => setShow((prev) => !prev)}>
                      {show ? 'Sembunyikan' : 'Lihat'}
                    </button>
                  </div>
                </Field>
                <Field label="Konfirmasi kata sandi">
                  <div className="password">
                    <input
                      name="confirm"
                      type={showConfirm ? 'text' : 'password'}
                      minLength={8}
                      autoComplete="new-password"
                      placeholder="Ulangi kata sandi"
                      required
                    />
                    <button type="button" onClick={() => setShowConfirm((prev) => !prev)}>
                      {showConfirm ? 'Sembunyikan' : 'Lihat'}
                    </button>
                  </div>
                </Field>
                <button className="primary full" disabled={busy}>
                  {busy ? 'Memproses...' : 'Daftar akun'}
                </button>
              </form>
              <button
                type="button"
                className="link full"
                onClick={() => {
                  setMode('login')
                  clearFeedback()
                }}
              >
                Kembali ke halaman masuk
              </button>
            </>
          )}
        </div>
      </section>
      </main>

      <section className="auth-aeo-section" aria-labelledby="tentang-portal-heading">
        <div className="auth-aeo-inner">
          <article className="auth-aeo-summary">
            <h2 id="tentang-portal-heading">Tentang Portal Pembelajaran Informatika</h2>
            <p>
              Portal Pembelajaran Informatika adalah ruang belajar digital Kurikulum Merdeka untuk
              guru dan santri kelas VII–XII yang dikembangkan oleh {BRAND_NAME}. Seluruh materi PDF
              terkelompok per bab, tugas lintas kelas, kuis evaluasi mode fokus, serta lencana
              pencapaian terintegrasi dalam satu platform responsif yang dilindungi autentikasi dan
              pembatasan akses per kelas.
            </p>
          </article>

          <div className="auth-aeo-faq" aria-labelledby="faq-portal-heading">
            <h2 id="faq-portal-heading">Pertanyaan Umum (FAQ)</h2>
            <div className="auth-faq-list">
              {PORTAL_FAQS.map((item) => (
                <details className="auth-faq-item" key={item.question}>
                  <summary>{item.question}</summary>
                  <p>{item.answer}</p>
                </details>
              ))}
            </div>
          </div>

          <footer className="auth-aeo-footer">
            <p>
              © {new Date().getFullYear()} {BRAND_NAME} — {AUTHOR_NAME} · Kabupaten Wajo, Sulawesi
              Selatan, Indonesia
            </p>
          </footer>
        </div>
      </section>
    </div>
  )
}
