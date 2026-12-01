param(
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root "release"
$installer = Join-Path $root "installer"
$output = Join-Path $installer "output"

if (-not $SkipBuild) {
  Write-Host "==> Building production bundle (next build)..."
  Push-Location $root
  npm run build
  if ($LASTEXITCODE -ne 0) { throw "next build failed" }
  Pop-Location
}

Write-Host "==> Staging release to $release"
if (Test-Path $release) { Remove-Item $release -Recurse -Force }
New-Item -ItemType Directory -Force -Path $release | Out-Null

Write-Host "==> Copying app files..."
foreach ($f in @('package.json','package-lock.json','next.config.mjs','postcss.config.mjs','tailwind.config.js','jsconfig.json','.env.example','server.js','aigen-launch.bat','start-all.ps1')) {
  if (Test-Path (Join-Path $root $f)) { Copy-Item (Join-Path $root $f) $release }
}

Write-Host "==> Copying .next build (excluding cache)..."
robocopy (Join-Path $root ".next") (Join-Path $release ".next") /E /NFL /NDL /NJH /NJS /XD cache
if ($LASTEXITCODE -ge 8) { throw "robocopy .next failed" }

$builderProject = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder'
if (Test-Path (Join-Path $builderProject 'dist\index.html')) {
  Write-Host "==> Syncing embedded pc-builder into public\builder..."
  & (Join-Path $root "scripts\sync-builder.ps1") -SkipBuild
  if ($LASTEXITCODE -ne 0) { throw "sync-builder.ps1 failed" }
} elseif (Test-Path (Join-Path $root 'public\builder\index.html')) {
  Write-Warning "pc-builder build output is unavailable; packaging the existing embedded Builder copy."
} else {
  Write-Warning "pc-builder build output is unavailable; the embedded Builder will not be included in this release."
}

foreach ($d in @('public','workflows','voices','ffmpeg','scripts')) {
  if (Test-Path (Join-Path $root $d)) {
    Write-Host "==> Copying $d ..."
    $excludedDirs = switch ($d) {
      'public' {
        @('/XD', (Join-Path $root 'public\generated'), (Join-Path $root 'public\uploads'), (Join-Path $root 'public\leads'))
      }
      'scripts' {
        @('/XD', (Join-Path $root 'scripts\backups'))
      }
      default { @() }
    }
    robocopy (Join-Path $root $d) (Join-Path $release $d) /E /NFL /NDL /NJH /NJS @excludedDirs
    if ($LASTEXITCODE -ge 8) { throw "robocopy $d failed" }
  }
}

Write-Host "==> Staging installer scripts..."
New-Item -ItemType Directory -Force -Path (Join-Path $release "installer") | Out-Null
Copy-Item (Join-Path $installer "install-deps.bat") (Join-Path $release "installer")
Copy-Item (Join-Path $installer "install-comfy.ps1") (Join-Path $release "installer")

Write-Host "==> Creating runtime dirs..."
New-Item -ItemType Directory -Force -Path (Join-Path $release ".local") | Out-Null
New-Item -ItemType Directory -Force -Path (Join-Path $release "public\generated") | Out-Null

Write-Host "==> Installing production node_modules (npm ci --omit=dev)..."
Push-Location $release
npm ci --omit=dev --no-audit --no-fund
if ($LASTEXITCODE -ne 0) { throw "npm ci failed" }
Pop-Location

Write-Host "==> Pruning source maps from release node_modules..."
$pruned = 0
foreach ($map in Get-ChildItem (Join-Path $release "node_modules") -Recurse -File -Filter "*.map" -ErrorAction SilentlyContinue) {
  Remove-Item $map.FullName -Force -ErrorAction SilentlyContinue
  $pruned++
}
Write-Host "  pruned $pruned source maps"

$workstationBackups = Join-Path $release 'scripts\backups'
if (Test-Path $workstationBackups) {
  Write-Host "==> Removing workstation-only backups from release payload..."
  Remove-Item -LiteralPath $workstationBackups -Recurse -Force
}

$unexpectedSecrets = Get-ChildItem $release -Force -Recurse -File | Where-Object {
  $_.Name -eq '.env.local' -or $_.Name -eq '.env' -or
    ($_.Name -like '.env.*' -and $_.Name -ne '.env.example') -or
    $_.Name -match '^(auth-password|creds|.*-key)\.txt$' -or
    $_.FullName.StartsWith($workstationBackups, [StringComparison]::OrdinalIgnoreCase)
}
if ($unexpectedSecrets) {
  $names = ($unexpectedSecrets | ForEach-Object { $_.FullName }) -join "`n"
  throw "Release contains local secret files and will not be packaged:`n$names"
}

$required = @('server.js','aigen-launch.bat','start-all.ps1','package.json','.next\BUILD_ID','node_modules\next\package.json')
foreach ($file in $required) {
  if (-not (Test-Path (Join-Path $release $file))) {
    throw "Required release file is missing: $file"
  }
}

$zipPath = Join-Path $output 'AigenStudio-Portable.zip'
New-Item -ItemType Directory -Force -Path $output | Out-Null
if (Test-Path $zipPath) { Remove-Item $zipPath -Force }
Add-Type -AssemblyName System.IO.Compression.FileSystem
[System.IO.Compression.ZipFile]::CreateFromDirectory(
  $release,
  $zipPath,
  [System.IO.Compression.CompressionLevel]::Optimal,
  $false
)

$isccPath = (Get-Command ISCC.exe -ErrorAction SilentlyContinue).Source
if (-not $isccPath) {
  foreach ($candidate in @(
    "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe",
    "$env:ProgramFiles\Inno Setup 6\ISCC.exe"
  )) {
    if (Test-Path $candidate) { $isccPath = $candidate; break }
  }
}
if (-not $isccPath) { throw "Inno Setup 6 (ISCC.exe) is required to build the Windows installer." }
Write-Host "==> Building Windows installer..."
Push-Location $installer
try {
  & $isccPath '.\aigen-studio.iss'
  if ($LASTEXITCODE -ne 0) { throw "Inno Setup failed (exit $LASTEXITCODE)" }
} finally {
  Pop-Location
}

$installerPath = Join-Path $output 'AigenStudio-Setup.exe'
if (-not (Test-Path $installerPath)) { throw "Installer output missing: $installerPath" }

$size = (Get-ChildItem $release -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ""
Write-Host "Release staged at: $release"
Write-Host ("Payload size: {0:N1} MB" -f ($size / 1MB))
Write-Host "Portable ZIP: $zipPath"
Write-Host "Windows installer: $installerPath"
