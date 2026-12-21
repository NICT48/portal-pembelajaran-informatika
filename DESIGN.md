# DESIGN.md — Portal Pembelajaran Informatika

Dokumen ini diselaraskan dengan implementasi aktual `src/styles.css`, `src/components/Shell.tsx`, `src/pages/AuthPage.tsx`, dan sistem penilaian berbobot fleksibel.

## 1. Arah Karakter & Identitas Visual
- **Identitas Ruang:** Ruang belajar digital pesantren dan sekolah untuk mata pelajaran Informatika (VII–XII) dengan gaya *Frost UI (Soft Glass)* bernuansa Emerald Informatika yang jernih, adaptif (Terang & Gelap), dan nyaman untuk membaca modul PDF maupun mengerjakan evaluasi.
- **Identitas Merek:** Emblem **NICTH-COM** (`public/nicth-com-logo.webp`, PNG/WebP transparan `160×160`) tampil di sudut kiri atas panel masuk (`AuthPage`), mendampingi kartu masuk utama dan pola sirkuit PCB.
- **Motif Latar (PCB Circuit Backdrop):** Pola jalur sirkuit `--pcb-pattern` (SVG *inline data URI* dengan jalur 45° dan titik *via pad*) diberi *radial vignette mask* lembut sehingga teks utama tetap sangat terbaca.
- **Ikon & Status:** Ikon navigasi menggunakan SVG monokrom seragam (`stroke-width: 1.75px`). Status dan lencana memakai komponen pill konsisten (`.status`, `.kkm-badge`), sementara beberapa aksi cepat, kepala bagian, dan umpan balik ringan memakai emoji ringkas untuk mempermudah pemindaian visual guru dan santri.

## 2. Sistem Warna & Token CSS (`src/styles.css`)

| Token | Mode Terang (`:root`) | Mode Gelap (`[data-theme='dark']`) | Penggunaan |
| :--- | :--- | :--- | :--- |
| `--bg` | `#EEF6F4` | `#060B09` | Warna dasar kanvas |
| `--surface` | `rgba(255, 255, 255, 0.68)` | `rgba(16, 25, 22, 0.62)` | Permukaan kartu & panel kaca |
| `--surface-strong` | `rgba(255, 255, 255, 0.84)` | `rgba(18, 28, 24, 0.84)` | Kartu fokus, modal, dan elemen kontras tinggi |
| `--surface-soft` | `rgba(241, 249, 246, 0.56)` | `rgba(22, 34, 30, 0.54)` | Latar halus baris sekunder |
| `--surface-hover` | `rgba(236, 253, 245, 0.78)` | `rgba(26, 42, 37, 0.74)` | Status hover interaktif |
| `--input-bg` | `rgba(255, 255, 255, 0.74)` | `rgba(13, 21, 18, 0.66)` | Latar input, select, dan textarea |
| `--text` | `#091310` | `#F8FAFC` | Judul & teks utama |
| `--text-body` | `#2C3E38` | `#CBD5E1` | Teks isi paragraf |
| `--text-muted` | `#5B7069` | `#94A3B8` | Label sekunder & metadata |
| `--border` | `rgba(5, 150, 105, 0.20)` | `rgba(52, 211, 153, 0.18)` | Garis batas utama kartu/panel |
| `--accent` | `#059669` | `#10B981` | Tombol aksi utama, menu aktif, progres |
| `--accent-hover` | `#047857` | `#059669` | Status hover tombol utama |
| `--accent-secondary` | `#0D9488` | `#14B8A6` | Aksen pendukung teal |
| `--accent-fg` | `#FFFFFF` | `#031B13` | Warna teks di atas `--accent` |
| `--header-bg` | `rgba(255, 255, 255, 0.62)` | `rgba(12, 20, 17, 0.60)` | Bilah atas (*sticky header*) |

- **Tipografi:** `--font-sans` (`Inter`, `Geist`, sistem UI) dan `--font-mono` (`JetBrains Mono`, `Geist Mono`, `Fira Code`).
- **Spasi & Radius:** Skala spasi kelipatan 4px (`--space-1: 4px` s.d. `--space-10: 40px`) dan radius `--radius-sm: 10px`, `--radius-md: 14px`, `--radius-lg: 20px`.
- **Glassmorphism:** `--glass-blur: blur(18px) saturate(165%)` (terang) / `blur(18px) saturate(160%)` (gelap) dengan `--glass-specular` untuk kilau tepi dalam.

## 3. Struktur Navigasi Sidebar (`src/components/Shell.tsx`)

### Peran Guru
- **Utama:** `Beranda`, `Agenda`
- **Pembelajaran:** `Kelas`, `Materi PDF`
- **Evaluasi:** `Tugas`, `Kuis`, `Pengumpulan`, `Rekap Nilai`
- **Sistem:** `Pengguna`, `Storage`

### Peran Santri
- **Utama:** `Beranda`, `Agenda`
- **Pembelajaran:** `Materi`
- **Evaluasi:** `Tugas Saya`, `Kuis`, `Pengumpulan Saya`, `Nilai Saya`

Tombol bawah sidebar diseragamkan (`Panduan` dan `Keluar`) dengan ikon `28×28px`, serta dilengkapi `scrollbar` tipis `5px` yang selaras dengan tema aktif. Bilah atas dipadatkan (`52px`) agar area kerja lebih lega di layar laptop maupun ponsel.

## 4. Pola Halaman & Interaksi Utama
- **Halaman Masuk (`AuthPage`):** Tata letak adaptif satu layar (`100svh` dengan `clamp(...)` dan *media query* layar pendek `max-height: 640px`) tanpa *scrollbar* berlebih, lengkap dengan logo `NICTH-COM`, alur `Lupa kata sandi?`, dan toggle `Lihat/Sembunyikan` kata sandi pada mode masuk maupun registrasi.
- **Beranda (`Dashboard`):**
  - **Santri:** Kartu progres belajar, **3 Tenggat Terdekat** (menggabungkan tugas aktif belum dikumpulkan dan kuis belum dikerjakan dengan prioritas item mendatang), serta papan pengumuman.
  - **Guru:** Antrean pengumpulan belum dinilai, **Progres Baca per Kelas**, papan pengumuman, dan **Aksi Cepat** (termasuk `Agenda tenggat`, `Kelola kuis`, dan `Rekap nilai`).
- **Manajemen Pengguna (`UsersPage`):** Satu tombol baris `Aksi ▾` membuka modal aksi terpadu (Ubah Kelas, Ubah Nama, Atur Ulang Kata Sandi, Aktivasi/Nonaktifkan, Salin Email, Hapus Permanen) dengan tombol `← Kembali` antar sub-modal. Penghapusan santri menjalankan RPC database terlebih dahulu sebelum menghapus berkas fisik di Storage.
- **Rekap & Nilai (`GradesSummaryPage` & `MyGradesPage`):** Hanya menghitung tugas dengan status aktif (`status === 'active' || !status`). Guru dapat menyesuaikan **bobot nilai akhir fleksibel** (`Tugas %` / otomatis `Kuis = 100% - Tugas %`, bawaan `50/50`) melalui helper `src/lib/gradeWeights.ts`, tersimpan otomatis di `localStorage` perangkat dan tercermin pada tabel, header cetak PDF, serta ekspor CSV.
- **Aksesibilitas & Navigasi Cepat:** Tombol global gulir ke atas (`ScrollToTopButton`, muncul setelah scroll `> 320px`, tersembunyi saat cetak), skeleton loading shimmer, serta satu blok `@media print` terpadu untuk pencetakan rekap nilai yang rapi.
