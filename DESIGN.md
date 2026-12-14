# DESIGN.md — Portal Pembelajaran Informatika

## 1. Arah Karakter & Identitas Ruang
- **Identitas Ruang:** Ruang belajar digital pesantren dan sekolah untuk mata pelajaran Informatika (VII–XII) yang tenang, jernih, terstruktur, dan berfokus pada keterbacaan modul PDF serta alur tugas/penilaian tanpa distraksi visual.
- **Motif Identitas (PCB Circuit Backdrop):** Mengganti pola kotak-kotak (*graph paper*) pada layar masuk (`AuthPage`) dan kartu sambutan (`Dashboard`) dengan jalur sirkuit *motherboard* (PCB 45° dengan titik *via pad*) yang diberi *masking* radial agar jalur memudar di area teks utama dan tetap menjaga keterbacaan tinggi.
- **Penghapusan Pola Generik (`antislop-ui`):**
  - Menghapus kapsul label huruf kapital di atas judul utama (`INFORMATIKA VII-XII`); informasi jenjang dan kelas dipadukan secara alami ke dalam konteks subjudul dan bilah header.
  - Menghapus seluruh emoji dekoratif pada judul bagian, status sematan, dan tombol; diganti dengan ikon monokrom vektor dengan ketebalan garis seragam (`1.75px`).
  - Menghapus kotak bersarang (*nested boxes*) seperti kotak kutipan di dalam kartu sambutan; kutipan ayat ditata dengan garis aksen kiri tipis tanpa lapisan kartu ganda.

## 2. Sistem Warna & Token CSS (`:root`)
Palet dibatasi pada **3 warna inti netral** dan **1 warna aksen tunggal** yang hadir hanya pada titik keputusan utama:
- **Core 1 — Permukaan Dasar:** `#f6f9f7` (Terang) / `#0b1210` (Gelap)
- **Core 2 — Permukaan Kartu & Garis Batas:** `#ffffff` & `#dbe4df` (Terang) / `#15211d` & `#22332d` (Gelap)
- **Core 3 — Tipografi / Tinta:** `#101c17`, `#485b53`, `#70837b` (Terang) / `#edf4f1`, `#9bb0a7`, `#6c8178` (Gelap)
- **1 Deliberate Accent — Emerald Informatika:** `#0d7a52` (Terang) / `#26b882` (Gelap), dipakai khusus untuk tombol aksi utama, penanda menu aktif, dan bilah progres.

## 3. Dosis Glassmorphism, Bayangan & Glow
- **Glassmorphism (Maksimal 2 Permukaan Fokus):**
  1. Kartu masuk utama pada halaman Login (`auth-card`) menggunakan efek kaca buram (`backdrop-filter: blur(16px) saturate(140%)`) agar jalur sirkuit PCB di belakangnya terasa hidup tanpa mengganggu kontras input.
  2. Bilah atas (*sticky header*) dan dialog modal aktif pada ruang aplikasi menggunakan efek kaca buram; sidebar dan kartu konten tetap solid (`--surface`) agar nyaman dibaca lama.
- **Elevasi Bayangan (`--shadow-float`):** Mayoritas komponen duduk rata dengan batas `1px solid var(--border)`. Bayangan melayang hanya diterapkan pada `auth-card`, modal dialog, dan *toast* notifikasi.
- **Aksen Cahaya (`--glow-accent`):** Dibatasi pada tombol aksi utama saat interaksi/fokus dan tepi fokus input.

## 4. Hierarki Tata Letak Berbasis Keputusan
- **Halaman Masuk (`AuthPage`):** Pembagian dua kolom asimetris dengan latar sirkuit PCB penuh, panel pengantar dengan tipografi langsung tanpa kapsul huruf kapital, serta kartu masuk *glassmorphism* yang ringkas.
- **Navigasi (`Shell`):** Menu dikelompokkan berdasarkan alur kerja (Santri: *Utama*, *Pembelajaran*; Guru: *Ringkasan*, *Akademik*, *Administrasi*), penanda aktif yang konsisten pada desktop maupun laci ponsel, tombol `Escape` untuk menutup menu seluler, serta atribut aksesibilitas lengkap (`aria-expanded`, `aria-current`).
- **Beranda (`Dashboard`):**
  - **Santri:** Memprioritaskan kartu **Lanjutkan Belajar** (progres baca materi dan rata-rata nilai) berdampingan dengan **Status Tugas & Peringkat Kelas** tanpa deretan 4 kartu statistik seragam yang datar, serta menyematkan pengumuman kelas secara ringkas.
  - **Guru:** Memprioritaskan **Antrean Tindak Lanjut** (jumlah pengumpulan tugas yang belum dinilai dengan tombol langsung ke halaman penilaian), **Papan Pengumuman Kelas**, serta ringkasan kelas aktif, materi PDF, tugas, dan akses cepat pengelolaan.
