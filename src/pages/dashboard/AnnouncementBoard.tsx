import type { Announcement } from '../../lib/announcements'
import { date } from '../../lib/format'

export default function AnnouncementBoard({
  teacher,
  announcements,
  loading,
  onOpenCreate,
  onTogglePin,
  onRequestDelete,
}: {
  teacher: boolean
  announcements: Announcement[]
  loading: boolean
  onOpenCreate: () => void
  onTogglePin: (ann: Announcement) => void
  onRequestDelete: (ann: Announcement) => void
}) {
  if (!teacher && announcements.length === 0) return null

  return (
    <section className="stat announcement-board">
      <div className="announcement-board-head">
        <div>
          <h2>📢 Papan Pengumuman Kelas</h2>
          <small>
            {teacher
              ? 'Sematkan jadwal ujian, tautan pertemuan, atau info penting untuk santri.'
              : 'Informasi dan pengumuman terbaru dari Guru.'}
          </small>
        </div>
        {teacher && (
          <button type="button" className="primary" onClick={onOpenCreate}>
            + Buat Pengumuman
          </button>
        )}
      </div>

      {loading ? (
        <div className="announcement-empty">
          <small>Memuat pengumuman...</small>
        </div>
      ) : announcements.length === 0 ? (
        teacher && (
          <div className="announcement-empty">
            <p>
              Belum ada pengumuman aktif. Klik <b>+ Buat Pengumuman</b> untuk menyampaikan info ke
              santri.
            </p>
          </div>
        )
      ) : (
        <div className="announcement-list">
          {announcements.map((ann) => (
            <article
              key={ann.id}
              className={`announcement-row ${ann.pinned ? 'is-pinned' : ''}`}
            >
              <div className="announcement-row-body">
                <div className="announcement-row-meta">
                  {ann.pinned && <span className="badge-pinned">📌 Disematkan</span>}
                  <span className="pill">
                    {ann.classes?.name ? `Kelas ${ann.classes.name}` : 'Semua Kelas'}
                  </span>
                  <small className="mono-date">{date(ann.created_at)}</small>
                </div>
                <strong className="announcement-row-title">{ann.title}</strong>
                <p className="announcement-row-text">{ann.content}</p>
              </div>

              {teacher && (
                <div className="announcement-row-actions">
                  <button type="button" onClick={() => onTogglePin(ann)}>
                    {ann.pinned ? 'Lepas' : '📌 Sematkan'}
                  </button>
                  <button
                    type="button"
                    className="danger"
                    onClick={() => onRequestDelete(ann)}
                  >
                    Hapus
                  </button>
                </div>
              )}
            </article>
          ))}
        </div>
      )}
    </section>
  )
}
