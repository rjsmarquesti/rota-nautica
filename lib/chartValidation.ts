export const MAX_IMPORTED_CHART_BYTES = 750 * 1024 * 1024

export type ImportedChartValidationCode =
  | 'invalid_name'
  | 'invalid_size'
  | 'unsupported_format'
  | 'file_too_large'

export type ImportedChartValidation =
  | { ok: true }
  | { ok: false; code: ImportedChartValidationCode }

export function validateImportedChartAsset(asset: { name: string; size: number }): ImportedChartValidation {
  const name = asset.name.trim()
  if (!name || name.includes('/') || name.includes('\\') || name.includes('..')) {
    return { ok: false, code: 'invalid_name' }
  }
  if (!Number.isFinite(asset.size) || asset.size <= 0) return { ok: false, code: 'invalid_size' }
  if (!name.toLowerCase().endsWith('.mbtiles')) return { ok: false, code: 'unsupported_format' }
  if (asset.size > MAX_IMPORTED_CHART_BYTES) return { ok: false, code: 'file_too_large' }
  return { ok: true }
}
export function normalizeImportedChartName(filename: string): string {
  return filename
    .trim()
    .replace(/[\\/]+/g, ' ')
    .replace(/\.mbtiles$/i, '')
    .replace(/[^\p{L}\p{N} _.-]+/gu, ' ')
    .replace(/^\.+|\.+$/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 80) || 'Carta importada'
}

export function buildLocalMbtilesUrl(fileUri: string): string {
  if (!fileUri.startsWith('file:///')) throw new Error('A carta precisa estar no armazenamento privado do aplicativo.')
  return `mbtiles://${fileUri.slice('file://'.length)}`
}

const SQLITE_HEADER = new TextEncoder().encode('SQLite format 3\0')

export function hasMbtilesSignature(bytes: Uint8Array): boolean {
  if (bytes.length < SQLITE_HEADER.length) return false
  return SQLITE_HEADER.every((value, index) => bytes[index] === value)
}

export function hasRequiredMbtilesTables(tableNames: string[]): boolean {
  const normalized = new Set(tableNames.map((name) => name.trim().toLowerCase()))
  return normalized.has('metadata') && normalized.has('tiles')
}
