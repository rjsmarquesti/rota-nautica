import { useState, useEffect, useCallback, useRef } from 'react'
import NetInfo, { type NetInfoState } from '@react-native-community/netinfo'
import { fetchManifest } from '../lib/dhnManifest'
import { getVisibleCharts, type DhnChart, type DhnManifest, type ViewBounds } from '../lib/dhnCatalog'
import { getMaxZoomForConnection, subscribeDhnConfig, temAcessoDHN } from '../lib/tiles'

const DEBOUNCE_MS = 400
const MAX_VISIBLE_CHARTS = 10

export function useDhnCharts() {
  const [manifest, setManifest] = useState<DhnManifest | null>(null)
  const [visibleCharts, setVisibleCharts] = useState<DhnChart[]>([])
  const [loading, setLoading] = useState(true)
  const [connectionType, setConnectionType] = useState('unknown')
  const debounceTimer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const manifestRef = useRef<DhnManifest | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      if (!temAcessoDHN()) { if (active) setLoading(false); return }
      if (active) setLoading(true)
      const next = await fetchManifest()
      if (!active) return
      manifestRef.current = next
      setManifest(next)
      setLoading(false)
    }
    load()
    const unsubscribeAuth = subscribeDhnConfig(load)
    const unsubscribeNet = NetInfo.addEventListener((state: NetInfoState) => setConnectionType(state.type ?? 'unknown'))
    return () => {
      active = false
      unsubscribeAuth()
      unsubscribeNet()
      if (debounceTimer.current) clearTimeout(debounceTimer.current)
    }
  }, [])

  const onViewportChange = useCallback((bounds: ViewBounds, zoom: number) => {
    if (debounceTimer.current) clearTimeout(debounceTimer.current)
    debounceTimer.current = setTimeout(() => {
      const current = manifestRef.current
      setVisibleCharts(current ? getVisibleCharts(current, bounds, zoom).slice(0, MAX_VISIBLE_CHARTS) : [])
    }, DEBOUNCE_MS)
  }, [])

  return { manifest, visibleCharts, loading, connectionType, maxZoomForConnection: getMaxZoomForConnection(connectionType), onViewportChange }
}
