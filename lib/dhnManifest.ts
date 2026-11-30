import { getManifestUrl } from './tiles'
import { getConfig, setConfig } from './db'
import { validateManifest, type DhnManifest } from './dhnCatalog'

const CACHE_KEY = 'dhn_manifest_cache'
const CACHE_TTL_MS = 24 * 60 * 60 * 1000 // 24h

let manifestCache: DhnManifest | null = null

/**
 * Busca o manifesto de cartas DHN do servidor.
 * Usa cache em SQLite (24h) + cache em memória para a sessão.
 */
export async function fetchManifest(): Promise<DhnManifest | null> {
  // 1. Cache em memória
  if (manifestCache) return manifestCache

  // 2. Cache em SQLite
  const cached = getConfig(CACHE_KEY)
  if (cached) {
    try {
      const parsed = validateManifest(JSON.parse(cached))
      if (parsed && Date.now() - new Date(parsed.generatedAt).getTime() < CACHE_TTL_MS) {
        manifestCache = parsed
        return parsed
      }
    } catch {
      // cache corrompido — ignora
    }
  }

  // 3. Buscar do servidor
  const url = getManifestUrl()
  if (!url) return null

  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(10000) })
    if (!res.ok) return null

    const data = validateManifest(await res.json())
    if (!data) return null

    manifestCache = data
    setConfig(CACHE_KEY, JSON.stringify(data))
    return data
  } catch {
    // sem conexão — retorna cache mesmo que expirado
    if (cached) {
      try { manifestCache = validateManifest(JSON.parse(cached)) } catch { /* ignore */ }
    }
    return manifestCache
  }
}

/**
 * Retorna manifesto cacheado (síncrono). Útil para UI que já carregou.
 */
export function getCachedManifest(): DhnManifest | null {
  return manifestCache
}

/**
 * Limpa cache (útil no logout).
 */
export function clearManifestCache(): void {
  manifestCache = null
}
