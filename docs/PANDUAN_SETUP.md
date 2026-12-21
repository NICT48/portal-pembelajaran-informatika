# Portal Pembelajaran Informatika

Portal siap pasang dengan React + Vite + TypeScript, Supabase Auth/PostgreSQL/Storage, dan Cloudflare Pages.

## Yang sudah tersedia

- Login Guru dan Santri
- Pendaftaran Santri dengan status menunggu persetujuan
- Kelas Informatika VII A/B sampai XII A/B
- Manajemen status dan kelas Santri
- Materi PDF privat per kelas, pratinjau, dan unduh
- Tugas per satu atau beberapa kelas
- Pengumpulan tugas privat, unggah ulang, dan status terlambat
- Nilai dan umpan balik
- Row Level Security untuk membatasi akses antar-kelas
- Desain teknologi-Islam responsif

## Batas versi gratis

- PDF materi maksimal 10 MB
- Tugas maksimal 2 MB
- Jangan menyimpan video di Storage
- Simpan hanya berkas tugas terbaru

---

# BAGIAN 1 — Persiapan komputer

## 1. Instal aplikasi

Instal:

1. Node.js LTS dari https://nodejs.org
2. Git dari https://git-scm.com/downloads
3. Visual Studio Code dari https://code.visualstudio.com

Setelah selesai, buka **Command Prompt** dan periksa:

```bash
node -v
npm -v
git --version
```

Jika ketiganya menampilkan nomor versi, lanjutkan.

## 2. Ekstrak paket

Ekstrak ZIP ini. Folder utama bernama:

```text
portal-pembelajaran-informatika
```

Klik kanan folder, pilih **Open with Code**. Pada VS Code pilih **Terminal > New Terminal**.

Jangan menjalankan `npm install` sebelum Supabase selesai disiapkan. Aplikasi memerlukan URL dan publishable key.

---

# BAGIAN 2 — Membuat Supabase

## 3. Membuat proyek

1. Buka https://supabase.com
2. Klik **Start your project** dan masuk.
3. Klik **New project**.
4. Isi nama: `portal-pembelajaran-informatika`.
5. Buat password database yang kuat dan simpan.
6. Pilih region terdekat yang tersedia.
7. Klik **Create new project** dan tunggu sampai siap.

## 4. Membuat database, kelas, keamanan, dan Storage

1. Di sidebar Supabase buka **SQL Editor**.
2. Klik **New query**.
3. Buka file `supabase/01_schema_and_security.sql` dari paket ini.
4. Salin seluruh isinya.
5. Tempel di SQL Editor.
6. Klik **Run** satu kali.

Hasil yang benar: `Success. No rows returned` atau sukses tanpa pesan error.

Script ini membuat semua tabel, 12 kelas awal, RLS, bucket privat, dan fungsi pengumpulan/penilaian. Supabase menggunakan RLS untuk membatasi baris yang boleh dibaca atau diubah oleh pengguna.

Untuk fitur lengkap (Progres Membaca, Papan Pengumuman, Kuis Server-Side, Manajemen Storage, dan Admin Santri), jalankan juga secara berurutan di SQL Editor:
1. `supabase/04_reading_progress.sql`
2. `supabase/05_complete_schema_and_security.sql`

## 5. Pengaturan Authentication

1. Buka **Authentication > Providers > Email**.
2. Pastikan Email aktif.
3. Untuk uji awal, buka pengaturan email dan nonaktifkan **Confirm email**.
4. Setelah portal stabil, Anda dapat mengaktifkan konfirmasi email kembali.

## 6. Membuat akun Guru pertama

1. Buka **Authentication > Users**.
2. Klik **Add user > Create new user**.
3. Isi:
   - Email: `guru@sekolah.id`
   - Password: `Guru123!`
   - Centang agar akun langsung terkonfirmasi jika opsi tersedia.
4. Klik **Create user**.
5. Kembali ke **SQL Editor**.
6. Buka `supabase/02_promote_teacher.sql`.
7. Salin, tempel, lalu klik **Run**.

Hasil terakhir harus menunjukkan:

```text
role = teacher
status = active
```

Segera ganti email dan password demo sebelum dipakai resmi.

## 7. Menyalin Project URL dan Publishable Key

1. Di dashboard Supabase klik **Connect** atau buka **Project Settings > API Keys**.
2. Salin **Project URL**.
3. Salin **Publishable key**. Jika belum tersedia, gunakan **anon public key**.
4. Di folder proyek, salin `.env.example` menjadi `.env.local`.
5. Isi:

```env
VITE_SUPABASE_URL=https://ID-PROJECT.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=KEY_ANDA
```

Jangan pernah memakai `service_role key` di file ini.

---

# BAGIAN 3 — Menjalankan di komputer

## 8. Instal dan jalankan

Pada terminal VS Code:

```bash
npm install
npm run dev
```

Buka alamat yang ditampilkan, biasanya:

```text
http://localhost:5173
```

## 9. Uji akun Guru

Masuk melalui tab **Guru**:

```text
Email: guru@sekolah.id
Password: Guru123!
```

Pastikan menu berikut muncul:

- Beranda
- Pengguna
- Kelas
- Materi PDF
- Tugas
- Pengumpulan

## 10. Membuat akun Santri uji

1. Keluar dari akun Guru.
2. Klik **Daftar sebagai Santri**.
3. Isi email `santri@sekolah.id` dan password `Santri123!`.
4. Pilih kelas XI A.
5. Setelah pendaftaran, masuk kembali sebagai Guru.
6. Buka **Pengguna**.
7. Klik **Aktifkan** pada akun Santri.
8. Keluar, lalu login sebagai Santri.

Jika akun tidak terlihat, buka SQL Editor dan jalankan `supabase/03_activate_demo_student.sql`.

## 11. Uji alur lengkap

Lakukan sesuai urutan:

1. Guru membuat atau melihat kelas.
2. Guru membuka **Materi PDF** dan mengunggah PDF kecil.
3. Guru memilih kelas XI A sebagai penerima.
4. Santri XI A login dan membuka materi.
5. Guru membuat tugas untuk XI A.
6. Santri mengunggah tugas maksimal 2 MB.
7. Guru membuka **Pengumpulan**.
8. Guru membuka berkas, memberi nilai, dan umpan balik.
9. Santri membuka **Pengumpulan Saya** dan melihat hasil.

## 12. Memeriksa build produksi

Hentikan server dengan `Ctrl+C`, lalu jalankan:

```bash
npm run build
npm run preview
```

Buka alamat preview. Jika build gagal, baca pesan merah pada terminal dan jangan deploy dahulu.

---

# BAGIAN 4 — Menyimpan di GitHub

## 13. Membuat repository

1. Buka https://github.com/new
2. Nama repository: `portal-pembelajaran-informatika`
3. Pilih **Private** atau **Public**.
4. Jangan centang README, .gitignore, atau license karena semuanya sudah tersedia.
5. Klik **Create repository**.

## 14. Mengunggah kode

Pada terminal proyek:

```bash
git init
git add .
git commit -m "Portal Pembelajaran Informatika versi awal"
git branch -M main
git remote add origin https://github.com/USERNAME/portal-pembelajaran-informatika.git
git push -u origin main
```

Ganti `USERNAME` dengan nama akun GitHub Anda.

Pastikan `.env.local` tidak muncul di repository. File itu sudah masuk `.gitignore`.

---

# BAGIAN 5 — Membuat website online di Cloudflare Pages

## 15. Membuat deployment

1. Buka https://dash.cloudflare.com dan buat akun gratis.
2. Buka **Workers & Pages**.
3. Pilih **Create application**.
4. Pilih **Pages** atau **Import an existing Git repository**.
5. Hubungkan akun GitHub.
6. Pilih repository `portal-pembelajaran-informatika`.
7. Gunakan pengaturan:

```text
Production branch: main
Framework preset: Vite
Build command: npm run build
Build output directory: dist
```

## 16. Memasukkan environment variables

Sebelum deploy, tambahkan:

```text
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
```

Nilainya sama dengan `.env.local`.

Jangan memasukkan service-role key.

Klik **Save and Deploy**. Setelah selesai, Cloudflare memberikan alamat seperti:

```text
https://portal-pembelajaran-informatika.pages.dev
```

File `public/_redirects` sudah disediakan agar refresh halaman tidak menghasilkan 404.

## 17. Memasukkan URL website ke Supabase

1. Salin URL `pages.dev` Anda.
2. Buka Supabase **Authentication > URL Configuration**.
3. Isi **Site URL** dengan URL Cloudflare.
4. Tambahkan URL yang sama dalam **Redirect URLs**.
5. Simpan.

Jika nanti memakai domain sendiri, tambahkan domain tersebut juga.

---

# BAGIAN 6 — Peluncuran

## 18. Daftar pemeriksaan sebelum digunakan

### Keamanan

- [ ] Akun Guru memakai email nyata dan password baru
- [ ] Semua tabel menunjukkan RLS enabled
- [ ] Bucket `materials` dan `submissions` berstatus private
- [ ] `.env.local` tidak ada di GitHub
- [ ] Tidak ada service-role key di frontend atau GitHub
- [ ] Santri XI A tidak melihat data XI B
- [ ] Akun pending/inactive tidak dapat membuka portal

### Fungsi

- [ ] Login Guru
- [ ] Pendaftaran dan aktivasi Santri
- [ ] Login Santri
- [ ] Unggah dan pratinjau PDF
- [ ] Buat tugas
- [ ] Kumpulkan tugas
- [ ] Beri nilai
- [ ] Tampilkan umpan balik
- [ ] Tampilan ponsel nyaman digunakan

## 19. Pemeliharaan agar tetap gratis

- Batasi materi PDF 10 MB.
- Batasi tugas 2 MB.
- Hapus berkas uji.
- Hapus atau arsipkan berkas tugas semester lama.
- Jangan mengunggah video.
- Periksa menu **Storage > Usage** setiap minggu.
- Ekspor nilai secara berkala ke CSV.
- Buka atau gunakan portal secara rutin agar proyek gratis tidak lama tidak aktif.

## Troubleshooting

### Halaman putih dan pesan environment belum diisi
Periksa `.env.local`, lalu hentikan dan jalankan ulang `npm run dev`.

### Login Guru gagal
Periksa Authentication > Users, lalu jalankan kembali `02_promote_teacher.sql`.

### Santri selalu menunggu persetujuan
Login Guru, buka Pengguna, lalu klik Aktifkan.

### Upload ditolak
Periksa ukuran, format, status akun, dan Storage policies. PDF maksimal 10 MB; tugas maksimal 2 MB.

### Cloudflare build gagal
Pastikan Build command `npm run build`, output `dist`, dan kedua environment variables sudah dimasukkan.

### Refresh URL menghasilkan 404
Pastikan file `public/_redirects` ada dan berisi `/* /index.html 200`, lalu push ulang ke GitHub.



## Pembaruan Skrip SQL Keamanan & Kuis (Wajib Dijalankan Berurutan)
Setelah `01_schema_and_security.sql` hingga `05_complete_schema_and_security.sql`, jalankan juga dua skrip terbaru berikut di **Supabase SQL Editor**:

1. **`supabase/06_rls_and_rpc_hardening.sql`** — memperketat RLS, `REVOKE ... FROM PUBLIC`, serta validasi ketat path unggahan `submit_assignment_v2` (`split_part`).
2. **`supabase/07_quiz_review_after_due.sql`** — membatasi review soal & kunci jawaban kuis santri (`get_quiz_review_for_student`) agar baru terbuka setelah batas waktu kuis berakhir.
