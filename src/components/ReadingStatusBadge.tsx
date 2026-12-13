import type { ReadingProgress } from '../lib/readingProgress'

export default function ReadingStatusBadge({ progress }: { progress?: ReadingProgress }) {
  if (progress?.status === 'completed') {
    return <span className="reading-badge completed">✓ Selesai membaca</span>
  }
  if (progress?.status === 'reading') {
    return <span className="reading-badge reading">◔ Sedang dibaca · {Math.round(progress.progress_percent)}%</span>
  }
  return <span className="reading-badge not-started">○ Belum dibaca</span>
}

