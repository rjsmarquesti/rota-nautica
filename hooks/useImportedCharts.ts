import { useCallback, useState } from 'react'
import { useFocusEffect } from 'expo-router'
import { getImportedCharts, ImportedChart } from '../lib/db'

export function useImportedCharts(onlyVisible = false) {
  const [charts, setCharts] = useState<ImportedChart[]>([])

  const reload = useCallback(() => {
    const all = getImportedCharts()
    setCharts(onlyVisible ? all.filter(chart => chart.visible === 1) : all)
  }, [onlyVisible])

  useFocusEffect(useCallback(() => {
    reload()
  }, [reload]))

  return { charts, reload }
}
