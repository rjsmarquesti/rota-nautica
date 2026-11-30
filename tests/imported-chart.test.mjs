import assert from 'node:assert/strict'
import test from 'node:test'

import {
  MAX_IMPORTED_CHART_BYTES,
  buildLocalMbtilesUrl,
  hasMbtilesSignature,
  hasRequiredMbtilesTables,
  normalizeImportedChartName,
  validateImportedChartAsset,
} from '../lib/chartValidation.ts'

test('aceita somente MBTiles dentro do limite na fase experimental', () => {
  assert.deepEqual(validateImportedChartAsset({ name: 'guanabara.mbtiles', size: 80_000_000 }), { ok: true })
  assert.deepEqual(validateImportedChartAsset({ name: 'guanabara.KAP', size: 2_000_000 }), {
    ok: false,
    code: 'unsupported_format',
  })
  assert.deepEqual(validateImportedChartAsset({ name: 'guanabara.mbtiles', size: MAX_IMPORTED_CHART_BYTES + 1 }), {
    ok: false,
    code: 'file_too_large',
  })
})

test('rejeita nome vazio, caminhos disfarçados e tamanho inválido', () => {
  assert.deepEqual(validateImportedChartAsset({ name: '', size: 10 }), { ok: false, code: 'invalid_name' })
  assert.deepEqual(validateImportedChartAsset({ name: '../carta.mbtiles', size: 10 }), { ok: false, code: 'invalid_name' })
  assert.deepEqual(validateImportedChartAsset({ name: 'carta.mbtiles', size: 0 }), { ok: false, code: 'invalid_size' })
})

test('normaliza o nome sem permitir separadores ou caracteres perigosos', () => {
  assert.equal(normalizeImportedChartName(' Carta 1501 / Guanabara.mbtiles '), 'Carta 1501 Guanabara')
  assert.equal(normalizeImportedChartName('..\\1501.mbtiles'), '1501')
})

test('gera URL local MBTiles no formato aceito pelo MapLibre Native', () => {
  assert.equal(
    buildLocalMbtilesUrl('file:///data/user/0/br.com.divulgabr.rotanautica/files/charts/1501.mbtiles'),
    'mbtiles:///data/user/0/br.com.divulgabr.rotanautica/files/charts/1501.mbtiles',
  )
  assert.throws(() => buildLocalMbtilesUrl('https://example.com/1501.mbtiles'))
})

test('confirma a assinatura SQLite antes de aceitar o conteúdo como MBTiles', () => {
  assert.equal(hasMbtilesSignature(new TextEncoder().encode('SQLite format 3\0')), true)
  assert.equal(hasMbtilesSignature(new TextEncoder().encode('arquivo disfarçado')), false)
})

test('exige as tabelas metadata e tiles previstas pelo padrão MBTiles', () => {
  assert.equal(hasRequiredMbtilesTables(['metadata', 'tiles']), true)
  assert.equal(hasRequiredMbtilesTables(['tiles']), false)
  assert.equal(hasRequiredMbtilesTables(['metadata', 'outros']), false)
})
