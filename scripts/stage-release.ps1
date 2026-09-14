param(
  [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$release = Join-Path $root "release"
$installer = Join-Path $root "installer"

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
foreach ($f in @('package.json','package-lock.json','next.config.mjs','postcss.config.mjs','tailwind.config.js','jsconfig.json','.env.local','aigen-launch.bat')) {
  if (Test-Path (Join-Path $root $f)) { Copy-Item (Join-Path $root $f) $release }
}

Write-Host "==> Copying .next build (excluding cache)..."
robocopy (Join-Path $root ".next") (Join-Path $release ".next") /E /NFL /NDL /NJH /NJS /XD cache
if ($LASTEXITCODE -ge 8) { throw "robocopy .next failed" }

Write-Host "==> Syncing embedded pc-builder into public\builder..."
& (Join-Path $root "scripts\sync-builder.ps1") -SkipBuild
if ($LASTEXITCODE -ne 0) { throw "sync-builder.ps1 failed" }

foreach ($d in @('public','workflows','voices','ffmpeg','scripts')) {
  if (Test-Path (Join-Path $root $d)) {
    Write-Host "==> Copying $d ..."
    robocopy (Join-Path $root $d) (Join-Path $release $d) /E /NFL /NDL /NJH /NJS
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

$size = (Get-ChildItem $release -Recurse -File | Measure-Object -Property Length -Sum).Sum
Write-Host ""
Write-Host "Release staged at: $release"
Write-Host ("Payload size: {0:N1} MB" -f ($size / 1MB))
