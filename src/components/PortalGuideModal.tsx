import type { Profile } from '../lib/types'
import { Modal } from './UI'

const STUDENT_ITEMS = [
  {
    title: 'Membaca Materi PDF (Mode Fokus)',
    text: 'Buka menu Materi lalu klik salah satu sub-bab. Di desktop Anda dapat memakai tombol panah kiri/kanan untuk pindah halaman, +/- untuk zoom, dan Esc untuk kembali. Jangan lupa klik "Tandai selesai membaca" di halaman terakhir.',
  },
  {
    title: 'Mengumpulkan Tugas',
    text: 'Unggah berkas sesuai format yang diminta guru dengan ukuran maksimal 2 MB. Jika ingin memperbaiki jawaban sebelum dinilai, Anda dapat mengunggah ulang berkas terbaru.',
  },
  {
    title: 'Mengerjakan Kuis Pilihan Ganda',
    text: 'Jawaban tersimpan otomatis di perangkat selama ujian berlangsung, dan mode fokus akan dilanjutkan kembali bila halaman tidak sengaja ter-refresh. Hindari berpindah tab karena sistem akan menampilkan peringatan. Kunci jawaban dan pembahasan terbuka setelah tenggat waktu berakhir.',
  },
  {
    title: 'Memantau Progres di Nilai Saya',
    text: 'Gunakan menu Nilai Saya untuk melihat tugas yang sudah/belum dikumpulkan, skor kuis, dan rata-rata nilai Anda secara mandiri.',
  },
]

const TEACHER_ITEMS = [
  {
    title: 'Manajemen Kelas & Pengguna',
    text: 'Setujui akun santri baru dari menu Pengguna (bisa satuan atau massal), atur kelas, ubah nama, atau reset kata sandi langsung dari satu tabel.',
  },
  {
    title: 'Materi PDF & Progres Baca',
    text: 'Unggah materi PDF per bab (maksimal 10 MB per berkas) untuk satu atau beberapa kelas sekaligus, lalu pantau persentase baca lewat tombol Rekap Baca.',
  },
  {
    title: 'Tugas & Kuis Otomatis',
    text: 'Gunakan fitur Import CSV beserta template di menu Kuis untuk memasukkan banyak soal sekaligus. Sistem mengacak urutan soal & opsi secara deterministik per santri serta menyimpan nilai otomatis.',
  },
  {
    title: 'Rekap Nilai Terpadu & Arsip',
    text: 'Buka Rekap Nilai untuk melihat gabungan nilai tugas dan kuis. Klik judul kolom untuk mengurutkan, atur batas KKM, unduh CSV, atau cetak PDF. Arsipkan file CSV setiap akhir bab/ujian sebagai cadangan offline.',
  },
]

export default function PortalGuideModal({
  role,
  onClose,
}: {
  role: Profile['role']
  onClose: () => void
}) {
  const isTeacher = role === 'teacher'
  const items = isTeacher ? TEACHER_ITEMS : STUDENT_ITEMS

  return (
    <Modal
      title={isTeacher ? 'Panduan Singkat Guru' : 'Panduan Portal Santri'}
      onClose={onClose}
    >
      <div className="guide-list">
        {items.map((item, idx) => (
          <div className="guide-item" key={item.title}>
            <span className="guide-num">{idx + 1}</span>
            <div>
              <b>{item.title}</b>
              <p>{item.text}</p>
            </div>
          </div>
        ))}
      </div>
      <button type="button" className="primary full" onClick={onClose} style={{ marginTop: '14px' }}>
        Mengerti, Tutup Panduan
      </button>
    </Modal>
  )
}
