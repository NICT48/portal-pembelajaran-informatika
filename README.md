# Portal Pembelajaran Informatika

Aplikasi web pembelajaran Informatika berbasis peran (Guru dan Santri) dengan dukungan PWA, penampil PDF terintegrasi, dan pembatasan akses per kelas menggunakan Row Level Security (RLS).

**Produksi:** [portal-pembelajaran-informatika.pages.dev](https://www.google.com/search?q=https%3A%2F%2Fportal-pembelajaran-informatika.pages.dev)

## Fitur Utama

- **Autentikasi & Peran:** Login Guru dan Santri dengan alur pendaftaran Santri berstatus *pending* (menunggu persetujuan Guru).
- **Manajemen Kelas & Pengguna:** Pengelolaan 12 kelas Informatika (VII A/B hingga XII A/B), status akun, dan penempatan kelas Santri.
- **Materi PDF & Progres Baca:** Unggah, pratinjau, dan unduh materi PDF privat per kelas dilengkapi pelacakan status baca (`MaterialPdfReader`, `ReadingStatusBadge`).
- **Tugas & Pengumpulan:** Pembuatan tugas lintas satu atau beberapa kelas, pengumpulan berkas privat, unggah ulang, status keterlambatan, nilai, dan umpan balik.
- **Kuis & Pengumuman:** Modul kuis *server-side* dan papan pengumuman terintegrasi.
- **Manajemen Storage:** Pemantauan dan pengelolaan berkas di bucket privat `materials` dan `submissions`.
- **Progressive Web App (PWA):** Siap dipasang di perangkat dengan `vite-plugin-pwa` (`autoUpdate`).

## Teknologi

| Lapisan | Teknologi |
| --- | --- |
| Frontend | React 19, TypeScript 5.9, CSS murni |
| Build & PWA | Vite 7, `vite-plugin-pwa` |
| PDF Viewer | `react-pdf`, `pdfjs-dist` |
| Backend | Supabase (Auth, PostgreSQL, Storage, RLS) |
| Hosting | Cloudflare Pages |
| Otomasi & Lint | GitHub Actions (`supabase-keepalive.yml`), ESLint 9 |

## Struktur Direktori

```text
.
├── .github/workflows/
│   └── supabase-keepalive.yml   # Menjaga proyek Supabase gratis tetap aktif
├── public/                      # Aset statis, ikon PWA, logo, SEO, dan _redirects
├── src/
│   ├── components/              # ClassSelector, MaterialPdfReader, ReadingStatusBadge, Shell, Toast, UI
│   ├── lib/                     # announcements, api, format, quizzes, readingProgress, supabase, types
│   ├── pages/                   # Assignments, Auth, Classes, Dashboard, Materials, Quizzes, Storage, Submissions, Users
│   ├── App.tsx
│   ├── main.tsx
│   ├── styles.css
│   └── styles-reading-progress.css
├── supabase/                    # Skrip skema database, RLS, dan utilitas akun
│   ├── 01_schema_and_security.sql
│   ├── 02_promote_teacher.sql
│   ├── 03_activate_demo_student.sql
│   ├── 04_reading_progress.sql
│   └── 05_complete_schema_and_security.sql
├── DESIGN.md                    # Dokumentasi desain antarmuka
├── README_MULAI_DI_SINI.md      # Panduan instalasi & pemeliharaan lengkap
└── vite.config.ts
```

## Menjalankan Secara Lokal

### 1. Siapkan Supabase

Jalankan skrip SQL berikut secara berurutan di **SQL Editor** Supabase:

1. `supabase/01_schema_and_security.sql`
2. `supabase/04_reading_progress.sql`
3. `supabase/05_complete_schema_and_security.sql`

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
4. Pastikan file `public/_redirects` tetap ada (`/* /index.html 200`) agar routing SPA tidak menghasilkan 404 saat halaman di-refresh.
5. Daftarkan URL produksi pada **Site URL** dan **Redirect URLs** di Supabase **Authentication > URL Configuration**.

## Batasan Paket Gratis

- Ukuran PDF materi maksimal **10 MB**.
- Ukuran berkas tugas maksimal **2 MB** (simpan hanya unggahan terbaru).
- Jangan menyimpan berkas video di Supabase Storage.

Panduan instalasi pemula, daftar periksa peluncuran, dan *troubleshooting* tersedia lengkap di [README\_MULAI\_DI\_SINI.md](https://www.google.com/search?q=README_MULAI_DI_SINI.md).
