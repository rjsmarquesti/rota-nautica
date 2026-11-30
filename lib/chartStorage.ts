import { Directory, File, FileMode, Paths } from 'expo-file-system'
import { openDatabaseAsync } from 'expo-sqlite'
import {
  hasMbtilesSignature,
  hasRequiredMbtilesTables,
  normalizeImportedChartName,
  validateImportedChartAsset,
} from './chartValidation'

const chartsDirectory = new Directory(Paths.document, 'imported-charts')

function ensureChartsDirectory(): void {
  if (!chartsDirectory.exists) chartsDirectory.create({ intermediates: true, idempotent: true })
}
export interface StoredChartFile {
  displayName: string
  sourceFilename: string
  localUri: string
  sizeBytes: number
  fileHash: string | null
}

async function validateMbtilesStructure(file: File): Promise<void> {
  const db = await openDatabaseAsync(file.name, { useNewConnection: true }, file.parentDirectory.uri)
  try {
    const tables = await db.getAllAsync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name IN ('metadata', 'tiles')",
    )
    if (!hasRequiredMbtilesTables(tables.map((table) => table.name))) {
      throw new Error('invalid_mbtiles_structure')
    }

    const tile = await db.getFirstAsync<{ found: number }>('SELECT 1 AS found FROM tiles LIMIT 1')
    if (!tile) throw new Error('empty_mbtiles')
  } finally {
    await db.closeAsync()
  }
}

export async function storeImportedChart(source: File): Promise<StoredChartFile> {
  const validation = validateImportedChartAsset({ name: source.name, size: source.size })
  if (!validation.ok) throw new Error(validation.code)

  const handle = source.open(FileMode.ReadOnly)
  try {
    if (!hasMbtilesSignature(handle.readBytes(16))) throw new Error('invalid_mbtiles_signature')
  } finally {
    handle.close()
  }

  ensureChartsDirectory()
  const displayName = normalizeImportedChartName(source.name)
  const safeBase = displayName.replace(/[^\p{L}\p{N}_.-]+/gu, '-').replace(/^-+|-+$/g, '').toLowerCase()
  const destination = new File(chartsDirectory, `${Date.now()}-${safeBase || 'carta'}.mbtiles`)
  await source.copy(destination)

  if (!destination.exists || destination.size !== source.size) {
    if (destination.exists) destination.delete()
    throw new Error('copy_failed')
  }

  try {
    await validateMbtilesStructure(destination)
  } catch (error) {
    if (destination.exists) destination.delete()
    if (error instanceof Error && ['invalid_mbtiles_structure', 'empty_mbtiles'].includes(error.message)) throw error
    throw new Error('invalid_mbtiles_database')
  }

  return {
    displayName,
    sourceFilename: source.name,
    localUri: destination.uri,
    sizeBytes: destination.size,
    fileHash: destination.md5,
  }
}

export function deleteStoredChart(localUri: string): void {
  const file = new File(localUri)
  if (file.parentDirectory.uri !== chartsDirectory.uri) throw new Error('invalid_local_path')
  if (file.exists) file.delete()
}
