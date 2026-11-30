<#
.SYNOPSIS
  Processa cartas DHN (.kap) individuais em tiles raster para o servidor nginx.

.DESCRIPTION
  Para cada zip na pasta de entrada:
    1. Extrai o .kap
    2. Converte para GeoTIFF EPSG:3857 via Docker GDAL
    3. Gera tiles PNG (zoom 10-16) via gdal2tiles.py
    4. Extrai bbox WGS84 via gdalinfo
    5. Gera charts-manifest.json

.EXAMPLE
  .\process-dhn-charts.ps1
  .\process-dhn-charts.ps1 -InputDir "C:\path\to\zips" -OutputDir "C:\path\to\tiles-output"
#>

param(
  [string]$InputDir  = "C:\Users\Rogério\projetos-nautica\rota-nautica-cartas-dhn\raw",
  [string]$OutputDir = "C:\Users\Rogério\projetos-nautica\rota-nautica\scripts\nginx-tiles\tiles-output",
  [int]$ZoomMin = 10,
  [int]$ZoomMax = 16,
  [int]$Workers = 4,
  [string]$ResolveChartIdOnly = ''
)

$ErrorActionPreference = "Stop"

function Resolve-ChartId([string]$name) {
  if ($name -match '[\/]') { throw "Nome de carta inválido: $name" }
  $baseName = [IO.Path]::GetFileNameWithoutExtension($name).Trim().ToUpperInvariant()
  if ($baseName -match 'TRANSACOES|GEOTIFF' -or $baseName -notmatch '^[A-Z0-9]+(?:-[A-Z0-9]+)*$') {
    throw "Nome de carta inválido: $name"
  }
  return $baseName
}

if ($ResolveChartIdOnly) {
  Resolve-ChartId $ResolveChartIdOnly
  return
}
$GDAL_IMAGE = "rota-nautica-gdal:local"

# ── Preparação ────────────────────────────────────────────────────────────────

if (!(Test-Path $InputDir)) { throw "Pasta de entrada não encontrada: $InputDir" }

$tempDir   = Join-Path $OutputDir "_temp"
$chartsDir = Join-Path $OutputDir "charts"  # cada carta em subpasta
$manifest  = @()

New-Item -ItemType Directory -Force -Path $tempDir | Out-Null
New-Item -ItemType Directory -Force -Path $chartsDir | Out-Null

# Candidatos KAP; transações e GeoTIFF seguem pipelines separados.
$zips = Get-ChildItem $InputDir -Filter "*.zip" | Where-Object {
  $_.Name -notmatch "Transacoes|geotiff|Geotiff"
}
$seenChartIds = [System.Collections.Generic.HashSet[string]]::new([StringComparer]::OrdinalIgnoreCase)

Write-Host "=== Processamento DHN ===" -ForegroundColor Cyan
Write-Host "Entrada: $InputDir ($($zips.Count) zips válidos)"
Write-Host "Saída:   $OutputDir"
Write-Host "Zoom:    $ZoomMin-$ZoomMax"
Write-Host ""

$processed = 0
$erros = 0

foreach ($zip in $zips) {
  $processed++
  $chartId = ''
  $chartBase = ($zip.BaseName -replace '[^A-Za-z0-9_-]', '_') + "_$processed"

  Write-Host "[$processed/$($zips.Count)] $($zip.Name)" -NoNewline

  $zipTemp = Join-Path $tempDir $chartBase
  New-Item -ItemType Directory -Force -Path $zipTemp | Out-Null

  try {
    # 1. Extrair zip
    Expand-Archive -LiteralPath $zip.FullName -DestinationPath $zipTemp -Force

    # 2. Encontrar arquivo .kap
    $kapFile = Get-ChildItem $zipTemp -Filter "*.kap" -Recurse | Select-Object -First 1
    if (!$kapFile) {
      Write-Host " [SKIP: sem .kap]" -ForegroundColor Yellow
      continue
    }

    $chartId = Resolve-ChartId $kapFile.BaseName
    if (!$seenChartIds.Add($chartId)) {
      Write-Host " [SKIP: ID duplicado $chartId]" -ForegroundColor Yellow
      continue
    }

    # 3. Copiar para pasta de trabalho montável no Docker
    $dockerInput = Join-Path $tempDir "docker-input"
    New-Item -ItemType Directory -Force -Path $dockerInput | Out-Null
    Copy-Item $kapFile.FullName "$dockerInput\$chartId.kap" -Force

    # 4. Expandir paleta para RGB, reprojetar e gerar tiles XYZ por carta.
    $chartTileDir = Join-Path $chartsDir $chartId
    New-Item -ItemType Directory -Force -Path $chartTileDir | Out-Null
    $mountInput = $dockerInput
    $mountOutput = $chartsDir

    $previousErrorActionPreference = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $result = docker run --rm `
      -v "${mountInput}:/input:ro" `
      -v "${mountOutput}:/output" `
      $GDAL_IMAGE `
      bash -lc "set -euo pipefail; gdal_translate -expand rgb /input/$chartId.kap /tmp/$chartId-rgb.tif; gdalwarp -t_srs EPSG:3857 -r bilinear /tmp/$chartId-rgb.tif /tmp/$chartId-3857.tif; gdal2tiles.py --zoom $ZoomMin-$ZoomMax --processes $Workers --xyz --tilesize 256 --resampling bilinear /tmp/$chartId-3857.tif /output/$chartId"
    $gdalExitCode = $LASTEXITCODE
    $ErrorActionPreference = $previousErrorActionPreference
    if ($gdalExitCode -ne 0) { throw "GDAL falhou para carta $chartId (exit $gdalExitCode): $($result -join ' ')" }

    $ErrorActionPreference = "Continue"
    $infoResult = docker run --rm `
      -v "${mountInput}:/input:ro" `
      $GDAL_IMAGE `
      gdalinfo -json "/input/$chartId.kap"
    $infoExitCode = $LASTEXITCODE
    $ErrorActionPreference = $previousErrorActionPreference
    if ($infoExitCode -ne 0) { throw "gdalinfo falhou para carta $chartId (exit $infoExitCode): $($infoResult -join ' ')" }

    # 5. Extrair bbox do output do gdalinfo -json
    $bbox = $null
    $jsonStr = ($infoResult | Out-String)
    try {
      $jsonObj = $jsonStr | ConvertFrom-Json -AsHashtable
      # Usar wgs84Extent (graus decimais) em vez de cornerCoordinates (Mercator)
      $extent = $jsonObj['wgs84Extent']
      if ($extent -and $extent['coordinates']) {
        $coords = $extent['coordinates'][0]  # polygon ring
        $lons = $coords | ForEach-Object { $_[0] }
        $lats = $coords | ForEach-Object { $_[1] }
        $bbox = @(
          ($lons | Measure-Object -Minimum).Minimum,
          ($lats | Measure-Object -Minimum).Minimum,
          ($lons | Measure-Object -Maximum).Maximum,
          ($lats | Measure-Object -Maximum).Maximum
        )
      }
    } catch {
      # Fallback: extrair coordenadas DMS do gdalinfo texto
      $ulLine = ($infoResult | Select-String "Upper Left").Line
      $lrLine = ($infoResult | Select-String "Lower Right").Line
      if ($ulLine -and $lrLine) {
        # Formato: ( 43d14' 0.00"W, 22d51'59.99"S)
        $dmsRegex = '\(\s*(\d+)d(\d+)''\s*([\d.]+)"([NSEW]),\s*(\d+)d(\d+)''\s*([\d.]+)"([NSEW])\s*\)'
        $ulDms = [regex]::Match($ulLine, $dmsRegex)
        $lrDms = [regex]::Match($lrLine, $dmsRegex)
        if ($ulDms.Success -and $lrDms.Success) {
          function Parse-Dms($d, $m, $s, $dir) {
            $dec = [double]$d + [double]$m/60 + [double]$s/3600
            if ($dir -eq 'S' -or $dir -eq 'W') { $dec = -$dec }
            return $dec
          }
          $ulLon = Parse-Dms $ulDms.Groups[1].Value $ulDms.Groups[2].Value $ulDms.Groups[3].Value $ulDms.Groups[4].Value
          $ulLat = Parse-Dms $ulDms.Groups[5].Value $ulDms.Groups[6].Value $ulDms.Groups[7].Value $ulDms.Groups[8].Value
          $lrLon = Parse-Dms $lrDms.Groups[1].Value $lrDms.Groups[2].Value $lrDms.Groups[3].Value $lrDms.Groups[4].Value
          $lrLat = Parse-Dms $lrDms.Groups[5].Value $lrDms.Groups[6].Value $lrDms.Groups[7].Value $lrDms.Groups[8].Value
          $bbox = @(
            [math]::Min($ulLon, $lrLon),
            [math]::Min($ulLat, $lrLat),
            [math]::Max($ulLon, $lrLon),
            [math]::Max($ulLat, $lrLat)
          )
        }
      }
    }

    if (!$bbox -or ($bbox[0] -eq 0 -and $bbox[2] -eq 0)) {
      Write-Host " [WARN: sem bbox]" -ForegroundColor Yellow
      $bbox = @(0, 0, 0, 0)
    }

    # 6. Determinar nome da carta
    $chartName = "Carta $chartId"

    # 7. Contar e medir tiles antes de adicionar ao manifesto
    $tileFiles = Get-ChildItem $chartTileDir -Filter "*.png" -Recurse -ErrorAction SilentlyContinue
    $tileCount = $tileFiles.Count
    $sizeBytes = ($tileFiles | Measure-Object Length -Sum).Sum
    if ($tileCount -eq 0) { throw "Nenhum tile PNG foi gerado para a carta $chartId" }

    $manifest += @{
      id        = $chartId
      name      = $chartName
      bbox      = $bbox
      minZoom   = $ZoomMin
      maxZoom   = $ZoomMax
      tileCount = $tileCount
      sizeBytes = $sizeBytes
    }
    Write-Host " OK ($tileCount tiles, bbox: $($bbox -join ','))" -ForegroundColor Green

  } catch {
    Write-Host " ERRO: $_" -ForegroundColor Red
    $erros++
  } finally {
    # Limpar temp
    if (Test-Path $zipTemp) { Remove-Item $zipTemp -Recurse -Force -ErrorAction SilentlyContinue }
    if (Test-Path $dockerInput) { Remove-Item $dockerInput -Recurse -Force -ErrorAction SilentlyContinue }
  }
}

# ── Gerar manifesto ───────────────────────────────────────────────────────────

$manifestObj = @{
  version     = 1
  generatedAt = (Get-Date).ToString("o")
  chartCount  = $manifest.Count
  charts      = $manifest | Sort-Object { [int]$_.id }
}

$manifestPath = Join-Path $OutputDir "charts-manifest.json"
$manifestObj | ConvertTo-Json -Depth 5 | Set-Content -Path $manifestPath -Encoding UTF8

# ── Limpar pasta temporária ───────────────────────────────────────────────────

Remove-Item $tempDir -Recurse -Force -ErrorAction SilentlyContinue

# ── Resumo ────────────────────────────────────────────────────────────────────

Write-Host ""
Write-Host "=== Concluído ===" -ForegroundColor Cyan
Write-Host "Cartas processadas: $($manifest.Count)"
Write-Host "Erros:              $erros"
Write-Host "Manifesto:          $manifestPath"
Write-Host "Tiles:              $chartsDir"

$totalSize = (Get-ChildItem $chartsDir -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host "Tamanho total:      $([math]::Round($totalSize / 1MB, 1)) MB"
