# Portal Pembelajaran Informatika

Aplikasi web pembelajaran Informatika berbasis peran (Guru dan Santri) dengan dukungan PWA, penampil PDF terintegrasi mode fokus baca, evaluasi tugas & kuis, serta pembatasan akses per kelas menggunakan Row Level Security (RLS).

**Produksi:** [portal-pembelajaran-informatika.pages.dev](https://portal-pembelajaran-informatika.pages.dev)

## Fitur Utama

- **Autentikasi & Peran:** Login Guru dan Santri dengan alur pendaftaran Santri berstatus *pending* (menunggu persetujuan Guru).
- **Manajemen Kelas & Pengguna:** Pengelolaan kelas Informatika, status akun, penempatan kelas Santri, serta pembersihan file Storage otomatis saat data dihapus.
- **Materi PDF & Mode Fokus Baca:** Unggah, pratinjau inline, dan unduh materi PDF privat per kelas dengan pintasan keyboard (`ArrowLeft`/`ArrowRight`, `+`/`-`, `Escape`) serta pelacakan status baca (`MaterialPdfReader`, `ReadingStatusBadge`).
- **Tugas & Pengumpulan:** Pembuatan tugas lintas kelas, pengumpulan berkas privat, unggah ulang, status keterlambatan, nilai, umpan balik, dan ekspor CSV.
- **Kuis & Evaluasi:** Modul kuis *server-side*, import soal dari CSV (dengan template), pengacakan soal & opsi deterministik per santri, autosave draf jawaban di `localStorage`, deteksi pindah tab ringan saat ujian, dan pembahasan kunci jawaban yang terbuka setelah tenggat `due_at`.
- **Rekap Nilai Terpadu & Nilai Saya:** Halaman rekap nilai tugas + kuis per kelas untuk Guru (urutkan kolom, batas KKM, filter status, ekspor CSV, dan cetak PDF) serta halaman **Nilai Saya** untuk Santri.
- **Papan Pengumuman & Manajemen Storage:** Pengumuman terintegrasi di Beranda serta pemantauan berkas privat bucket `materials` dan `submissions`.
- **Progressive Web App (PWA):** Siap dipasang di perangkat dengan `vite-plugin-pwa` (`autoUpdate`), chunk vendor terpisah, dan caching `pdf.worker` saat dibutuhkan.

## Teknologi

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 19, TypeScript 5.9, CSS murni |
| Build & PWA | Vite 7, `vite-plugin-pwa` |
| PDF Viewer | `react-pdf`, `pdfjs-dist` |
| Backend | Supabase (Auth, PostgreSQL, Storage, RLS) |
| Hosting | Cloudflare Pages |
| Otomasi & Lint | GitHub Actions (`ci.yml`, `supabase-keepalive.yml`), Dependabot, ESLint 9 |

## Struktur Direktori

```text
.
├── .github/
│   ├── dependabot.yml           # Pembaruan otomatis dependensi
│   └── workflows/
│       ├── ci.yml               # Lint & build otomatis pada push/PR ke main
│       └── supabase-keepalive.yml
├── docs/
│   └── PANDUAN_SETUP.md         # Panduan instalasi pemula & troubleshooting lengkap
├── public/                      # Aset statis, ikon PWA, logo WebP, _headers, _redirects, SEO
├── src/
│   ├── components/              # ClassSelector, ErrorBoundary, MaterialPdfReader, ReadingStatusBadge, Shell, Toast, UI
│   ├── lib/                     # announcements, api, format, quizzes, readingProgress, supabase, types
│   ├── pages/
│   │   ├── materials/           # Helper & modal Rekap Membaca
│   │   ├── quizzes/             # Helper & modal review/hasil Kuis
│   │   └── *.tsx                # Assignments, Auth, Classes, Dashboard, GradesSummary, Materials, MyGrades, Quizzes, Storage, Submissions, Users
│   ├── App.tsx
│   ├── main.tsx
│   ├── styles.css
│   └── styles-reading-progress.css
├── supabase/                    # Skrip skema database, RLS, hardening, dan utilitas akun
│   ├── 01_schema_and_security.sql
│   ├── 02_promote_teacher.sql
│   ├── 03_activate_demo_student.sql
│   ├── 04_reading_progress.sql
│   ├── 05_complete_schema_and_security.sql
│   ├── 06_rls_and_rpc_hardening.sql
│   └── 07_quiz_review_after_due.sql
├── DESIGN.md                    # Dokumentasi desain antarmuka
└── vite.config.ts
```

## Menjalankan Secara Lokal

### 1. Siapkan Supabase

Jalankan skrip SQL berikut secara berurutan di **SQL Editor** Supabase:

1. `supabase/01_schema_and_security.sql`
2. `supabase/04_reading_progress.sql`
3. `supabase/05_complete_schema_and_security.sql`
4. `supabase/06_rls_and_rpc_hardening.sql`
5. `supabase/07_quiz_review_after_due.sql`

Untuk akun awal:
- Buat user Guru di **Authentication > Users**, lalu jalankan `supabase/02_promote_teacher.sql`.
- Opsional (uji coba Santri): jalankan `supabase/03_activate_demo_student.sql` jika akun Santri belum terlihat.

### 2. Konfigurasi Environment

Salin `.env.example` menjadi `.env.local` lalu isi dengan kredensial proyek Supabase Anda:

```env
VITE_SUPABASE_URL=https://ID-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=KEY_ANDA
```

> Jangan pernah menggunakan `service_role` key di frontend atau memasukkannya ke repositori.

### 3. Instal & Jalankan

```bash
npm install
npm run dev
```

Perintah lainnya:

```bash
npm run build    # Type-check TypeScript + build produksi ke dist/
npm run preview  # Pratinjau hasil build produksi
npm run lint     # Pemeriksaan kode dengan ESLint
```

## Deployment (Cloudflare Pages)

1. Hubungkan repositori ini ke **Cloudflare Pages**.
2. Gunakan konfigurasi build berikut:
   - **Production branch:** `main`
   - **Framework preset:** `Vite`
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Tambahkan environment variables: `VITE_SUPABASE_URL` dan `VITE_SUPABASE_PUBLISHABLE_KEY`.
4. Pastikan `public/_redirects` (`/* /index.html 200`) dan `public/_headers` tetap ada.
5. Daftarkan URL produksi pada **Site URL** dan **Redirect URLs** di Supabase **Authentication > URL Configuration**.

## Batasan Paket Gratis

- Ukuran PDF materi maksimal **10 MB**.
- Ukuran berkas tugas maksimal **2 MB** (simpan hanya unggahan terbaru).
- Jangan menyimpan berkas video di Supabase Storage.

Panduan instalasi pemula, daftar periksa peluncuran, dan *troubleshooting* tersedia lengkap di [docs/PANDUAN_SETUP.md](docs/PANDUAN_SETUP.md).
