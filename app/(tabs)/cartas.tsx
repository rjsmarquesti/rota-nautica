import { useState } from 'react'
import { Alert, Linking, ScrollView, StyleSheet, Text, TouchableOpacity, View } from 'react-native'
import { router } from 'expo-router'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { File } from 'expo-file-system'
import { Ionicons } from '@expo/vector-icons'
import { COLORS, FONTS, RADIUS } from '../../constants/theme'
import { createImportedChart, deleteImportedChartRecord, setImportedChartVisible } from '../../lib/db'
import { deleteStoredChart, storeImportedChart } from '../../lib/chartStorage'
import { MAX_IMPORTED_CHART_BYTES, validateImportedChartAsset } from '../../lib/chartValidation'
import { useImportedCharts } from '../../hooks/useImportedCharts'
import ImportedChartCard from '../../components/ImportedChartCard'
import ChartImportProgress from '../../components/ChartImportProgress'

const DHN_RASTER_URL = 'https://www.marinha.mil.br/chm/dados-do-segnav-cartas-raster'

const ERROR_MESSAGES: Record<string, string> = {
  invalid_name: 'O nome do arquivo não é válido. Renomeie a carta e tente novamente.',
  invalid_size: 'O arquivo está vazio ou não pôde ser lido.',
  unsupported_format: 'Nesta fase experimental, selecione uma carta convertida para o formato MBTiles.',
  file_too_large: `O arquivo ultrapassa o limite experimental de ${Math.round(MAX_IMPORTED_CHART_BYTES / 1024 / 1024)} MB.`,
  duplicate_chart: 'Esta carta já foi importada neste aparelho.',
  copy_failed: 'Não foi possível copiar todo o arquivo para o armazenamento privado do aplicativo.',
  invalid_mbtiles_signature: 'O arquivo tem extensão MBTiles, mas não possui uma estrutura SQLite válida.',
  invalid_mbtiles_structure: 'O arquivo não contém as tabelas metadata e tiles exigidas pelo padrão MBTiles.',
  empty_mbtiles: 'A carta não contém nenhum bloco de mapa para exibir.',
  invalid_mbtiles_database: 'O arquivo não pôde ser aberto como uma base MBTiles válida.',
}

export default function CartasScreen() {
  const insets = useSafeAreaInsets()
  const { charts, reload } = useImportedCharts()
  const [selected, setSelected] = useState<File | null>(null)
  const [accepted, setAccepted] = useState(false)
  const [importing, setImporting] = useState(false)
  const [progress, setProgress] = useState(0)
  const [progressLabel, setProgressLabel] = useState('')

  async function selectFile() {
    const result = await File.pickFileAsync({ mimeTypes: '*/*' })
    if (result.canceled) return
    const validation = validateImportedChartAsset({ name: result.result.name, size: result.result.size })
    if (!validation.ok) {
      Alert.alert('Arquivo não compatível', ERROR_MESSAGES[validation.code])
      return
    }
    setSelected(result.result)
    setAccepted(false)
  }

  async function importSelected() {
    if (!selected || !accepted || importing) return
    setImporting(true)
    setProgress(0.2)
    setProgressLabel('Copiando para o armazenamento privado')
    let storedUri: string | null = null
    try {
      const stored = await storeImportedChart(selected)
      storedUri = stored.localUri
      setProgress(0.75)
      setProgressLabel('Registrando a carta no aparelho')
      createImportedChart({
        name: stored.displayName,
        sourceFilename: stored.sourceFilename,
        localUri: stored.localUri,
        sizeBytes: stored.sizeBytes,
        fileHash: stored.fileHash,
      })
      setProgress(1)
      setProgressLabel('Importação concluída')
      setSelected(null)
      setAccepted(false)
      reload()
      Alert.alert('Carta importada', 'O arquivo permanece somente neste aparelho e já pode ser exibido no mapa.')
    } catch (error) {
      if (storedUri) {
        try { deleteStoredChart(storedUri) } catch { /* mantém o erro original */ }
      }
      const code = error instanceof Error ? error.message : ''
      Alert.alert('Não foi possível importar', ERROR_MESSAGES[code] ?? 'Confira o arquivo e o espaço disponível no aparelho antes de tentar novamente.')
    } finally {
      setImporting(false)
      setProgress(0)
      setProgressLabel('')
    }
  }

  function toggleChart(id: number, visible: boolean) {
    setImportedChartVisible(id, visible)
    reload()
  }

  function confirmDelete(id: number, name: string, localUri: string) {
    Alert.alert('Excluir carta importada', `Remover “${name}” deste aparelho?`, [
      { text: 'Cancelar', style: 'cancel' },
      {
        text: 'Excluir',
        style: 'destructive',
        onPress: () => {
          try {
            deleteStoredChart(localUri)
            deleteImportedChartRecord(id)
            reload()
          } catch {
            Alert.alert('Não foi possível excluir', 'O arquivo não foi removido. Tente novamente.')
          }
        },
      },
    ])
  }

  return (
    <View style={[s.container, { paddingTop: insets.top }]}>
      <View style={s.header}>
        <TouchableOpacity style={s.backButton} onPress={() => router.back()} accessibilityRole="button" accessibilityLabel="Voltar">
          <Ionicons name="arrow-back" size={22} color={COLORS.text} />
        </TouchableOpacity>
        <View style={s.headerText}>
          <Text style={s.title}>Minhas cartas</Text>
          <Text style={s.subtitle}>Arquivos armazenados somente neste aparelho</Text>
        </View>
      </View>

      <ScrollView contentContainerStyle={[s.content, { paddingBottom: insets.bottom + 40 }]}>
        <View style={s.notice}>
          <Ionicons name="shield-checkmark-outline" size={22} color={COLORS.primary} />
          <View style={s.noticeText}>
            <Text style={s.noticeTitle}>Importação local</Text>
            <Text style={s.noticeBody}>O arquivo não é enviado para nossos servidores. Nesta prova técnica, o formato aceito é MBTiles.</Text>
          </View>
        </View>

        <View style={s.actions}>
          <TouchableOpacity style={s.primaryButton} onPress={selectFile} disabled={importing} accessibilityRole="button" accessibilityLabel="Selecionar arquivo MBTiles">
            <Ionicons name="document-attach-outline" size={20} color="#fff" />
            <Text style={s.primaryButtonText}>Selecionar MBTiles</Text>
          </TouchableOpacity>
          <TouchableOpacity style={s.secondaryButton} onPress={() => Linking.openURL(DHN_RASTER_URL)} accessibilityRole="link" accessibilityLabel="Acessar portal de cartas raster da DHN">
            <Ionicons name="open-outline" size={19} color={COLORS.primary} />
            <Text style={s.secondaryButtonText}>Acessar portal da DHN</Text>
          </TouchableOpacity>
        </View>

        {selected && (
          <View style={s.reviewCard}>
            <Text style={s.sectionTitle}>Revisar importação</Text>
            <Text style={s.fileName}>{selected.name}</Text>
            <Text style={s.fileMeta}>{(selected.size / 1024 / 1024).toFixed(1)} MB · Selecionada no aparelho</Text>
            <View style={s.warningBox}>
              <Text style={s.warningText}>Esta importação não comprova procedência, edição ou atualização da carta. Confira o datum e os Avisos aos Navegantes aplicáveis.</Text>
            </View>
            <TouchableOpacity
              style={s.acceptRow}
              onPress={() => setAccepted(value => !value)}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: accepted }}
              accessibilityLabel="Aceitar responsabilidade pela procedência e atualização da carta"
            >
              <Ionicons name={accepted ? 'checkbox' : 'square-outline'} size={24} color={accepted ? COLORS.primary : COLORS.textLight} />
              <Text style={s.acceptText}>Declaro que obtive este arquivo legitimamente e sou responsável por sua procedência, direito de uso, edição e atualização.</Text>
            </TouchableOpacity>
            {importing ? (
              <ChartImportProgress label={progressLabel} progress={progress} />
            ) : (
              <TouchableOpacity style={[s.importButton, !accepted && s.disabledButton]} onPress={importSelected} disabled={!accepted} accessibilityRole="button" accessibilityState={{ disabled: !accepted }}>
                <Text style={s.importButtonText}>Importar para este aparelho</Text>
              </TouchableOpacity>
            )}
          </View>
        )}

        <View style={s.listHeader}>
          <Text style={s.sectionTitle}>Cartas importadas</Text>
          <Text style={s.count}>{charts.length}</Text>
        </View>
        {charts.length === 0 ? (
          <View style={s.empty}>
            <Ionicons name="map-outline" size={44} color={COLORS.textLight} />
            <Text style={s.emptyTitle}>Nenhuma carta importada</Text>
            <Text style={s.emptyBody}>Selecione um arquivo MBTiles armazenado no aparelho para iniciar a prova técnica.</Text>
          </View>
        ) : (
          <View style={s.chartList}>
            {charts.map(chart => (
              <ImportedChartCard
                key={chart.id}
                chart={chart}
                onToggle={() => toggleChart(chart.id, chart.visible !== 1)}
                onDelete={() => confirmDelete(chart.id, chart.name, chart.local_uri)}
              />
            ))}
          </View>
        )}
      </ScrollView>
    </View>
  )
}

const s = StyleSheet.create({
  container: { flex: 1, backgroundColor: COLORS.bg },
  header: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 12, paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: COLORS.border, backgroundColor: COLORS.card },
  backButton: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  headerText: { flex: 1, paddingRight: 44 },
  title: { fontSize: FONTS.xl, fontWeight: '800', color: COLORS.text },
  subtitle: { fontSize: FONTS.xs, color: COLORS.textMuted, marginTop: 2 },
  content: { padding: 16, gap: 18 },
  notice: { flexDirection: 'row', gap: 12, padding: 14, borderRadius: RADIUS.md, backgroundColor: COLORS.primaryLight, borderWidth: 1, borderColor: '#BAE6FD' },
  noticeText: { flex: 1 },
  noticeTitle: { fontSize: FONTS.base, fontWeight: '800', color: COLORS.primaryDark },
  noticeBody: { fontSize: FONTS.sm, color: COLORS.text, lineHeight: 18, marginTop: 3 },
  actions: { gap: 10 },
  primaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: RADIUS.md, backgroundColor: COLORS.primary, paddingHorizontal: 16 },
  primaryButtonText: { color: '#fff', fontSize: FONTS.md, fontWeight: '800' },
  secondaryButton: { minHeight: 48, flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: RADIUS.md, borderWidth: 1, borderColor: COLORS.primary, paddingHorizontal: 16 },
  secondaryButtonText: { color: COLORS.primary, fontSize: FONTS.base, fontWeight: '700' },
  reviewCard: { backgroundColor: COLORS.card, borderWidth: 1, borderColor: COLORS.border, borderRadius: RADIUS.lg, padding: 16, gap: 12 },
  sectionTitle: { fontSize: FONTS.lg, fontWeight: '800', color: COLORS.text },
  fileName: { fontSize: FONTS.base, fontWeight: '700', color: COLORS.text },
  fileMeta: { fontSize: FONTS.sm, color: COLORS.textMuted },
  warningBox: { padding: 12, borderRadius: RADIUS.md, backgroundColor: COLORS.warningLight, borderWidth: 1, borderColor: '#FED7AA' },
  warningText: { fontSize: FONTS.sm, color: COLORS.text, lineHeight: 18 },
  acceptRow: { minHeight: 44, flexDirection: 'row', alignItems: 'flex-start', gap: 10, paddingVertical: 4 },
  acceptText: { flex: 1, fontSize: FONTS.sm, color: COLORS.text, lineHeight: 18 },
  importButton: { minHeight: 48, alignItems: 'center', justifyContent: 'center', borderRadius: RADIUS.md, backgroundColor: COLORS.primary, paddingHorizontal: 16 },
  disabledButton: { opacity: 0.45 },
  importButtonText: { color: '#fff', fontSize: FONTS.base, fontWeight: '800' },
  listHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  count: { minWidth: 28, height: 28, borderRadius: 14, textAlign: 'center', textAlignVertical: 'center', backgroundColor: COLORS.primaryLight, color: COLORS.primaryDark, fontWeight: '800' },
  empty: { alignItems: 'center', paddingVertical: 34, paddingHorizontal: 24 },
  emptyTitle: { marginTop: 12, fontSize: FONTS.md, fontWeight: '700', color: COLORS.textMuted },
  emptyBody: { marginTop: 6, fontSize: FONTS.sm, lineHeight: 18, textAlign: 'center', color: COLORS.textLight },
  chartList: { gap: 10 },
})
