import { createContext, useContext } from 'react'

export type ToastKind = 'success' | 'error' | 'info'

export interface ToastItem {
  id: number
  kind: ToastKind
  title?: string
  message: string
}

export interface ToastContextValue {
  showToast: (message: string, kind?: ToastKind, title?: string) => void
  toastSuccess: (message: string, title?: string) => void
  toastError: (message: string, title?: string) => void
  toastInfo: (message: string, title?: string) => void
}

export const ToastContext = createContext<ToastContextValue | null>(null)

export function useToast(): ToastContextValue {
  const ctx = useContext(ToastContext)
  if (!ctx) {
    return {
      showToast: (msg) => console.warn(msg),
      toastSuccess: (msg) => console.info(msg),
      toastError: (msg) => console.error(msg),
      toastInfo: (msg) => console.info(msg),
    }
  }
  return ctx
}

