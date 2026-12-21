import type { ClassRoom } from './types'

export function fmt(n: number | null | undefined): string {
  return n === null || n === undefined ? '-' : new Intl.NumberFormat('id-ID').format(n)
}

export function date(v: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(v))
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '-'
  try {
    return new Date(iso).toLocaleString('id-ID', {
      day: '2-digit',
      month: 'short',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    })
  } catch {
    return '-'
  }
}

export function escapeCsvCell(value: string | number | null | undefined): string {
  const str = value === null || value === undefined ? '' : String(value)
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`
  }
  return str
}

export function downloadCsvFile(
  filename: string,
  headers: string[],
  rows: Array<Array<string | number | null | undefined>>
): void {
  const lines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) => row.map(escapeCsvCell).join(',')),
  ]
  const bom = String.fromCharCode(0xfeff)
  const csvContent = bom + lines.join('\r\n')
  const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' })
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}

export function isSafeHttpUrl(rawUrl: string | null | undefined): boolean {
  if (!rawUrl) return false
  try {
    const parsed = new URL(rawUrl.trim())
    return parsed.protocol === 'http:' || parsed.protocol === 'https:'
  } catch {
    return false
  }
}

const classCollator = new Intl.Collator('id', { numeric: true, sensitivity: 'base' })

export function sortClassesByGrade(list: ClassRoom[]): ClassRoom[] {
  return [...list].sort((a, b) => {
    const orderA = a.grade_levels?.sort_order ?? 999
    const orderB = b.grade_levels?.sort_order ?? 999
    if (orderA !== orderB) return orderA - orderB
    return classCollator.compare(a.code || a.name, b.code || b.name)
  })
}


/**
 * Mengubah string tanggal ISO menjadi timestamp (milidetik) dengan aman.
 * Mengembalikan 0 bila nilai kosong atau tidak valid agar aman dipakai pada sort/perbandingan.
 */
export function toTimestamp(iso: string | null | undefined): number {
  if (!iso) return 0
  const ms = Date.parse(iso)
  return Number.isFinite(ms) ? ms : 0
}
