$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$outputRoot = Join-Path $projectRoot 'artifacts'
New-Item -ItemType Directory -Path $outputRoot -Force | Out-Null
Add-Type -AssemblyName System.IO.Compression.FileSystem
$archivePath = Join-Path $outputRoot 'CITY-PULSE-full-tracks.zip'
$stream = [System.IO.File]::Open($archivePath, [System.IO.FileMode]::Create)
$zip = [System.IO.Compression.ZipArchive]::new($stream, [System.IO.Compression.ZipArchiveMode]::Create)
try {
    $entries = @()
    foreach ($folder in @('src','scripts','tests','public','docs','dist')) {
        $entries += Get-ChildItem -LiteralPath (Join-Path $projectRoot $folder) -Recurse -File | Where-Object { $_.FullName -notmatch '[\\/]__pycache__[\\/]' }
    }
    foreach ($name in @('package.json','package-lock.json','vite.config.js','index.html','README.md','DATA_SOURCES.md','zenodo-record.json','.gitignore','启动项目.cmd','data/audit.json','data/summary.json','data/osm-query.txt')) {
        $entries += Get-Item -LiteralPath (Join-Path $projectRoot $name)
    }
    foreach ($file in $entries) {
        $relative = [System.IO.Path]::GetRelativePath($projectRoot,$file.FullName).Replace('\','/')
        [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile($zip,$file.FullName,$relative,[System.IO.Compression.CompressionLevel]::Optimal) | Out-Null
    }
} finally { $zip.Dispose(); $stream.Dispose() }
Get-Item -LiteralPath $archivePath | Select-Object FullName,Length
