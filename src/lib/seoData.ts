export interface PortalFaqItem {
  question: string
  answer: string
}

export const SITE_URL = 'https://portal-pembelajaran-informatika.pages.dev/'
export const SITE_NAME = 'Portal Pembelajaran Informatika'
export const DEFAULT_TITLE = 'Portal Pembelajaran Informatika — Kurikulum Merdeka | NICTH-COM'
export const DEFAULT_DESCRIPTION =
  "Portal pembelajaran Informatika Kurikulum Merdeka untuk Guru dan Santri kelas VII–XII: modul PDF terkelompok per bab, tugas kelas, kuis mode fokus, dan lencana pencapaian."
export const OG_IMAGE_URL = 'https://portal-pembelajaran-informatika.pages.dev/og-image.jpg'
export const AUTHOR_NAME = 'Andi Nuzul Maruf, S.Pd.'
export const BRAND_NAME = 'NICTH-COM'

export const PORTAL_FEATURES: readonly string[] = [
  "Dashboard berbasis peran untuk Guru dan Santri",
  "Pembaca modul PDF terintegrasi dengan pengelompokan per bab dan mode fokus baca",
  "Pelacakan progres membaca materi per kelas",
  "Manajemen tugas lintas kelas, pengumpulan berkas privat, dan umpan balik",
  "Kuis evaluasi mode fokus dengan pengacakan soal dan autosave draf jawaban",
  "Lencana pencapaian otomatis (achievement badges) dan halaman Agenda tenggat",
  "Rekap nilai terpadu dengan bobot tugas dan kuis fleksibel, ekspor CSV, dan cetak PDF",
  "Dukungan Progressive Web App (PWA) dengan mode terang dan gelap",
]

export const PORTAL_FAQS: readonly PortalFaqItem[] = [
  {
    question: "Apa itu Portal Pembelajaran Informatika?",
    answer: "Portal Pembelajaran Informatika adalah aplikasi web pembelajaran digital berbasis peran (Guru dan Santri) yang dirancang untuk mendukung mata pelajaran Informatika Kurikulum Merdeka dengan pembatasan akses per kelas menggunakan keamanan Row Level Security (RLS).",
  },
  {
    question: "Fitur apa saja yang tersedia untuk guru dan siswa?",
    answer: "Guru dapat mengelola kelas, pengguna, pengumuman, materi PDF per bab, tugas lintas kelas, kuis evaluasi dengan impor CSV, serta rekap nilai terpadu dengan ekspor CSV dan cetak PDF. Siswa (santri) dapat membaca modul PDF dengan pelacakan progres, memantau Agenda tenggat, mengumpulkan tugas, mengerjakan kuis, melihat nilai, dan mengumpulkan lencana pencapaian.",
  },
  {
    question: "Bagaimana cara menggunakan pembaca PDF per bab dan kuis mode fokus?",
    answer: "Setelah masuk sesuai akun dan kelas masing-masing, pilih menu Materi untuk membuka modul PDF yang sudah dikelompokkan per bab dalam tampilan inline mode fokus baca. Untuk evaluasi, buka menu Kuis untuk memulai kuis mode fokus yang dilengkapi pengacakan soal per siswa, penyimpanan otomatis draf jawaban, serta pembahasan setelah tenggat berakhir.",
  },
  {
    question: "Apakah portal ini bisa diakses dari HP maupun laptop?",
    answer: "Ya. Portal ini dirancang responsif untuk browser desktop maupun ponsel serta mendukung teknologi Progressive Web App (PWA), sehingga dapat dipasang ke layar utama perangkat dan mendukung tema terang maupun gelap.",
  },
  {
    question: "Apa fungsi lencana pencapaian (achievement badges)?",
    answer: "Lencana pencapaian diberikan secara otomatis untuk mengapresiasi progres belajar siswa, seperti ketuntasan membaca materi per bab dan kelulusan kuis evaluasi sesuai batas KKM yang ditetapkan guru.",
  },
  {
    question: "Kurikulum dan jenjang apa saja yang didukung?",
    answer: "Portal ini mendukung pembelajaran Informatika Kurikulum Merdeka dengan struktur jenjang kelas VII, VIII, IX, X, XI, dan XII yang dapat diatur sesuai kelas aktif oleh guru.",
  },
  {
    question: "Siapa pengembang Portal Pembelajaran Informatika?",
    answer: "Portal Pembelajaran Informatika dikembangkan oleh Andi Nuzul Maruf, S.Pd. melalui NICTH-COM di Kabupaten Wajo, Sulawesi Selatan, Indonesia.",
  },
]
