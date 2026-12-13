import type { ReactNode } from 'react'

export function Loader() {
  return (
    <div className="loader">
      <span></span>
      <p>Memuat data...</p>
    </div>
  )
}

export function Empty({ text }: { text: string }) {
  return (
    <div className="empty">
      <div>⌁</div>
      <b>Belum ada data</b>
      <p>{text}</p>
    </div>
  )
}

export function Notice({
  text,
  type = 'error',
}: {
  text: string
  type?: 'error' | 'success'
}) {
  return <div className={`notice ${type}`}>{text}</div>
}

export function Modal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  return (
    <div className="modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="modal">
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" onClick={onClose} aria-label="Tutup">
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  )
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  )
}

export function PageHead({
  title,
  text,
  action,
}: {
  title: string
  text: string
  action?: ReactNode
}) {
  return (
    <div className="page-head">
      <div>
        <h1>{title}</h1>
        <p>{text}</p>
      </div>
      {action}
    </div>
  )
}

