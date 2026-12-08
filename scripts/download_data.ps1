param([switch]$IncludeBasemap)
$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$rawRoot = Join-Path $projectRoot 'data\raw'
New-Item -ItemType Directory -Path $rawRoot -Force | Out-Null
$archive = Join-Path $rawRoot 'shared-bicycle.zip'
if (-not (Test-Path -LiteralPath $archive)) {
    Invoke-WebRequest -Uri 'https://zenodo.org/api/records/17415891/files/Shared%20bicycle%20data.zip/content' -OutFile $archive
}
$expectedHash = '424170f200889440fd3ef473f38537a3'
if ((Get-FileHash -LiteralPath $archive -Algorithm MD5).Hash.ToLowerInvariant() -ne $expectedHash) {
    throw 'Source archive checksum mismatch; compare with Zenodo record 17415891.'
}
Expand-Archive -LiteralPath $archive -DestinationPath (Join-Path $rawRoot 'xiamen') -Force
if ($IncludeBasemap) {
    Invoke-WebRequest -Uri 'https://raw.githubusercontent.com/nvkelso/natural-earth-vector/master/geojson/ne_10m_land.geojson' -OutFile (Join-Path $rawRoot 'natural-earth-land.geojson')
    $mapQuery = Get-Content -LiteralPath (Join-Path $projectRoot 'data\osm-query.txt') -Raw
    $mapUrl = 'https://overpass.kumi.systems/api/interpreter?data=' + [uri]::EscapeDataString($mapQuery)
    Invoke-WebRequest -Uri $mapUrl -OutFile (Join-Path $rawRoot 'osm-xiamen.json') -TimeoutSec 120
}
Write-Output 'Source files downloaded and checksum verified. Run scripts/prepare_data.py next.'
