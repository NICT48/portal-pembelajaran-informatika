import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from 'react'

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastItem {
  id: number
  kind: ToastKind
  title?: string
  message: string
}

interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind, title?: string) => void
  toastSuccess: (message: string, title?: string) => void
  toastError: (message: string, title?: string) => void
  toastInfo: (message: string, title?: string) => void
}

const ToastContext = createContext<ToastContextValue | null>(null)

export function ToastProvider({ children }: { children: ReactNode }) {
  const [items, setItems] = useState<ToastItem[]>([])
  const counterRef = useRef(1)

  const removeToast = useCallback((id: number) => {
    setItems((prev) => prev.filter((item) => item.id !== id))
  }, [])

  const showToast = useCallback(
    (message: string, kind: ToastKind = 'info', title?: string) => {
      const id = counterRef.current++
      setItems((prev) => [...prev.slice(-3), { id, kind, title, message }])
      window.setTimeout(() => {
        removeToast(id)
      }, 4200)
    },
    [removeToast]
  )

  const toastSuccess = useCallback(
    (message: string, title = 'Berhasil') => showToast(message, 'success', title),
    [showToast]
  )
  const toastError = useCallback(
    (message: string, title = 'Terjadi Kendala') => showToast(message, 'error', title),
    [showToast]
  )
  const toastInfo = useCallback(
    (message: string, title = 'Informasi') => showToast(message, 'info', title),
    [showToast]
  )

  return (
    <ToastContext.Provider value={{ showToast, toastSuccess, toastError, toastInfo }}>
      {children}
      <div className="toast-stack" role="region" aria-label="Notifikasi">
        {items.map((item) => (
          <div key={item.id} className={`toast-card ${item.kind}`}>
            <div className="toast-icon">
              {item.kind === 'success' ? '✓' : item.kind === 'error' ? '!' : 'i'}
            </div>
            <div className="toast-body">
              {item.title && <b>{item.title}</b>}
              <span>{item.message}</span>
            </div>
            <button
              type="button"
              className="toast-close"
              onClick={() => removeToast(item.id)}
              aria-label="Tutup notifikasi"
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </ToastContext.Provider>
  )
}

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    return {
      showToast: (msg) => alert(msg),
      toastSuccess: (msg) => alert(msg),
      toastError: (msg) => alert(msg),
      toastInfo: (msg) => alert(msg),
    }
  }
  return ctx
}

// Komponen dialog konfirmasi modern pengganti window.confirm()
export function ConfirmDialog({
  open,
  title,
  message,
  confirmText = 'Ya, Lanjutkan',
  cancelText = 'Batal',
  danger = false,
  onConfirm,
  onCancel,
}: {
  open: boolean
  title: string
  message: string
  confirmText?: string
  cancelText?: string
  danger?: boolean
  onConfirm: () => void
  onCancel: () => void
}) {
  useEffect(() => {
    if (!open) return
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') onCancel()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, onCancel])

  if (!open) return null

  return (
    <div className="modal-backdrop" onClick={onCancel}>
      <div
        className="modal confirm-modal"
        onClick={(e) => e.stopPropagation()}
        style={{ maxWidth: '440px' }}
      >
        <div className="modal-head">
          <h2>{title}</h2>
          <button type="button" onClick={onCancel} aria-label="Tutup">
            ×
          </button>
        </div>
        <p style={{ whiteSpace: 'pre-line', lineHeight: 1.6, margin: '14px 0 20px' }}>
          {message}
        </p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: '8px' }}>
          <button type="button" className="secondary-btn" onClick={onCancel}>
            {cancelText}
          </button>
          <button
            type="button"
            className={danger ? 'danger-solid-btn' : 'primary'}
            onClick={onConfirm}
          >
            {confirmText}
          </button>
        </div>
      </div>
    </div>
  )
}
