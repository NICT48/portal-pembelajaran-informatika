import { Component, type ErrorInfo, type ReactNode } from 'react'

type ErrorBoundaryProps = {
  children: ReactNode
  resetKey?: string
}

type ErrorBoundaryState = {
  hasError: boolean
  isChunkError: boolean
  message: string
}

function isChunkLoadMessage(msg: string) {
  return (
    msg.includes('Failed to fetch dynamically imported module') ||
    msg.includes('Importing a module script failed') ||
    msg.includes('Loading chunk') ||
    msg.includes('ChunkLoadError')
  )
}

export default class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = {
    hasError: false,
    isChunkError: false,
    message: '',
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    const msg = error?.message || ''
    return {
      hasError: true,
      isChunkError: isChunkLoadMessage(msg),
      message: msg,
    }
  }

  componentDidCatch(error: Error, info: ErrorInfo) {
    console.error('Portal ErrorBoundary:', error, info)
  }

  componentDidUpdate(prevProps: ErrorBoundaryProps) {
    if (this.state.hasError && prevProps.resetKey !== this.props.resetKey) {
      this.setState({ hasError: false, isChunkError: false, message: '' })
    }
  }

  render() {
    if (!this.state.hasError) return this.props.children

    return (
      <div
        role="alert"
        style={{
          maxWidth: '520px',
          margin: '48px auto',
          padding: '28px 24px',
          borderRadius: '16px',
          border: '1px solid var(--border)',
          background: 'var(--surface)',
          textAlign: 'center',
          boxShadow: '0 8px 24px rgba(0, 0, 0, 0.06)',
        }}
      >
        <h2 style={{ margin: '0 0 8px', fontSize: '18px' }}>
          {this.state.isChunkError ? 'Halaman Perlu Dimuat Ulang' : 'Terjadi Gangguan Saat Memuat'}
        </h2>
        <p style={{ margin: '0 0 18px', fontSize: '14px', color: 'var(--text-muted)', lineHeight: 1.55 }}>
          {this.state.isChunkError
            ? 'Aplikasi mungkin baru saja diperbarui atau koneksi sempat terputus. Silakan muat ulang halaman untuk mendapatkan versi terbaru.'
            : 'Maaf, bagian ini tidak dapat ditampilkan sementara waktu. Coba muat ulang halaman.'}
        </p>
        <button
          type="button"
          className="primary"
          onClick={() => window.location.reload()}
        >
          Muat Ulang Halaman
        </button>
      </div>
    )
  }
}
