import { Text, View, StyleSheet } from 'react-native'
import { COLORS, FONTS, RADIUS } from '../constants/theme'

export default function ChartImportProgress({ label, progress }: { label: string; progress: number }) {
  const safeProgress = Math.max(0, Math.min(1, progress))
  return (
    <View accessibilityRole="progressbar" accessibilityValue={{ min: 0, max: 100, now: Math.round(safeProgress * 100) }}>
      <Text style={s.label}>{label}</Text>
      <View style={s.track}>
        <View style={[s.fill, { width: `${safeProgress * 100}%` }]} />
      </View>
      <Text style={s.percent}>{Math.round(safeProgress * 100)}%</Text>
    </View>
  )
}

const s = StyleSheet.create({
  label: { fontSize: FONTS.sm, color: COLORS.text, fontWeight: '600', marginBottom: 8 },
  track: { height: 8, borderRadius: RADIUS.full, backgroundColor: COLORS.border, overflow: 'hidden' },
  fill: { height: 8, borderRadius: RADIUS.full, backgroundColor: COLORS.primary },
  percent: { marginTop: 6, fontSize: FONTS.xs, color: COLORS.textMuted, textAlign: 'right' },
})
