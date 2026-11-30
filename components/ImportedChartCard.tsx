import { Text, TouchableOpacity, View, StyleSheet } from 'react-native'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS, RADIUS } from '../constants/theme'
import type { ImportedChart } from '../lib/db'

function formatBytes(bytes: number): string {
  const mb = bytes / (1024 * 1024)
  return mb >= 1024 ? `${(mb / 1024).toFixed(1)} GB` : `${mb.toFixed(0)} MB`
}

export default function ImportedChartCard({
  chart,
  onToggle,
  onDelete,
}: {
  chart: ImportedChart
  onToggle: () => void
  onDelete: () => void
}) {
  const visible = chart.visible === 1
  return (
    <View style={s.card}>
      <View style={s.iconWrap}>
        <Ionicons name="map-outline" size={22} color={COLORS.primary} />
      </View>
      <View style={s.content}>
        <Text style={s.name} numberOfLines={2}>{chart.name}</Text>
        <Text style={s.meta}>{formatBytes(chart.size_bytes)} · Fornecida pelo usuário</Text>
        <Text style={s.date}>Importada em {new Date(chart.imported_at).toLocaleDateString('pt-BR')}</Text>
      </View>
      <TouchableOpacity
        style={s.action}
        onPress={onToggle}
        accessibilityRole="switch"
        accessibilityState={{ checked: visible }}
        accessibilityLabel={`${visible ? 'Ocultar' : 'Exibir'} ${chart.name} no mapa`}
      >
        <Ionicons name={visible ? 'eye' : 'eye-off-outline'} size={21} color={visible ? COLORS.primary : COLORS.textLight} />
      </TouchableOpacity>
      <TouchableOpacity
        style={s.action}
        onPress={onDelete}
        accessibilityRole="button"
        accessibilityLabel={`Excluir ${chart.name}`}
      >
        <Ionicons name="trash-outline" size={20} color={COLORS.danger} />
      </TouchableOpacity>
    </View>
  )
}

const s = StyleSheet.create({
  card: { flexDirection: 'row', alignItems: 'center', backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.md, padding: 12, gap: 10 },
  iconWrap: { width: 44, height: 44, borderRadius: RADIUS.md, backgroundColor: COLORS.primaryLight, alignItems: 'center', justifyContent: 'center' },
  content: { flex: 1, minWidth: 0 },
  name: { color: COLORS.text, fontSize: FONTS.base, fontWeight: '700' },
  meta: { color: COLORS.textMuted, fontSize: FONTS.xs, marginTop: 3 },
  date: { color: COLORS.textLight, fontSize: FONTS.xs, marginTop: 2 },
  action: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
})
