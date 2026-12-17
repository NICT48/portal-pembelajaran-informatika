import type { Material } from '../../lib/types'
import { formatDateTime } from '../../lib/format'
import type {
  ReadingStatus,
  StudentReadingDetail,
  TeacherReadingSummary,
} from '../../lib/readingProgress'
import { Empty, Modal } from '../../components/UI'

export default function ReadingSummaryModal({
  material,
  summaries,
  studentDetails,
  filteredDetails,
  statusFilter,
  loadingDetails,
  detailsError,
  onChangeStatusFilter,
  onExportCsv,
  onRefresh,
  onClose,
}: {
  material: Material
  summaries: TeacherReadingSummary[]
  studentDetails: StudentReadingDetail[]
  filteredDetails: StudentReadingDetail[]
  statusFilter: 'all' | ReadingStatus
  loadingDetails: boolean
  detailsError: string
  onChangeStatusFilter: (next: 'all' | ReadingStatus) => void
  onExportCsv: () => void
  onRefresh: () => void
  onClose: () => void
}) {
  return (
    <Modal title={`Rekap Membaca: ${material.title}`} onClose={onClose}>
      <div style={{ display: 'flex', flexDirection: 'column', gap: '12px' }}>
        {summaries.length > 0 && (
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            {summaries.map((s) => (
              <span key={s.class_id} className="pill">
                {s.class_name}: {s.completed_students}/{s.target_students} selesai
              </span>
            ))}
          </div>
        )}

        <div
          style={{
            display: 'flex',
            flexWrap: 'wrap',
            justifyContent: 'space-between',
            alignItems: 'center',
            gap: '8px',
          }}
        >
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              type="button"
              className={statusFilter === 'all' ? 'primary' : undefined}
              onClick={() => onChangeStatusFilter('all')}
            >
              Semua ({studentDetails.length})
            </button>
            <button
              type="button"
              className={statusFilter === 'completed' ? 'primary' : undefined}
              onClick={() => onChangeStatusFilter('completed')}
            >
              Selesai ({studentDetails.filter((s) => s.status === 'completed').length})
            </button>
            <button
              type="button"
              className={statusFilter === 'reading' ? 'primary' : undefined}
              onClick={() => onChangeStatusFilter('reading')}
            >
              Sedang Baca ({studentDetails.filter((s) => s.status === 'reading').length})
            </button>
            <button
              type="button"
              className={statusFilter === 'not_started' ? 'primary' : undefined}
              onClick={() => onChangeStatusFilter('not_started')}
            >
              Belum Baca ({studentDetails.filter((s) => s.status === 'not_started').length})
            </button>
          </div>

          <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px' }}>
            <button
              type="button"
              disabled={loadingDetails || filteredDetails.length === 0}
              onClick={onExportCsv}
            >
              📥 Unduh CSV
            </button>
            <button type="button" disabled={loadingDetails} onClick={onRefresh}>
              {loadingDetails ? 'Memuat...' : '↻ Segarkan'}
            </button>
          </div>
        </div>

        {detailsError && <p style={{ color: '#b91c1c', margin: 0 }}>{detailsError}</p>}

        {loadingDetails ? (
          <p>Memuat daftar progres santri...</p>
        ) : filteredDetails.length === 0 ? (
          <Empty text="Tidak ada data santri pada filter ini." />
        ) : (
          <div className="table-wrap" style={{ maxHeight: '380px' }}>
            <table>
              <thead>
                <tr>
                  <th>Nama Santri</th>
                  <th>Kelas</th>
                  <th>Status</th>
                  <th>Waktu</th>
                </tr>
              </thead>
              <tbody>
                {filteredDetails.map((row) => (
                  <tr key={row.student_id}>
                    <td style={{ fontWeight: 600 }}>{row.full_name}</td>
                    <td>{row.class_name}</td>
                    <td>
                      {row.status === 'completed' && (
                        <span className="status graded">✓ Selesai (100%)</span>
                      )}
                      {row.status === 'reading' && (
                        <span className="status pending">
                          Sedang baca ({Math.round(row.progress_percent)}%)
                        </span>
                      )}
                      {row.status === 'not_started' && <span className="status">Belum dibaca</span>}
                    </td>
                    <td style={{ fontSize: '0.8rem' }}>
                      {row.status === 'completed'
                        ? formatDateTime(row.completed_at)
                        : row.status === 'reading'
                          ? formatDateTime(row.last_read_at)
                          : '-'}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </Modal>
  )
}
