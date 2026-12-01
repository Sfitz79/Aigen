# Builds the pc-builder app and copies the latest dist into public/builder so the
# aigen app serves an always-current embedded copy. Writes build-info.json for the version badge.
#
# Usage:  powershell -ExecutionPolicy Bypass -File scripts/sync-builder.ps1 [-SkipBuild]
#
# This is also wired into stage-release.ps1 so the release bundle ships the latest builder.

param(
    [switch]$SkipBuild
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$projectDir = "C:\Users\simon\OneDrive\PCTECHGUY\pc-builder"
$dist = Join-Path $projectDir "dist"
$outDir = Join-Path $root "public\builder"

if (-not (Test-Path (Join-Path $projectDir "package.json"))) {
    Write-Host "ERROR: Builder project not found at $projectDir" -ForegroundColor Red
    exit 1
}

if (-not $SkipBuild) {
    Write-Host "Building pc-builder in $projectDir ..." -ForegroundColor Cyan
    Push-Location $projectDir
    try {
        npm run build
        if ($LASTEXITCODE -ne 0) { Write-Host "ERROR: npm run build failed (exit $LASTEXITCODE)" -ForegroundColor Red; exit $LASTEXITCODE }
    }
    finally {
        Pop-Location
    }
}

if (-not (Test-Path (Join-Path $dist "index.html"))) {
    Write-Host "ERROR: $dist\index.html not found" -ForegroundColor Red
    exit 1
}

Write-Host "Syncing $dist -> $outDir ..." -ForegroundColor Cyan
if (Test-Path $outDir) {
    Remove-Item -LiteralPath $outDir -Recurse -Force
}
New-Item -ItemType Directory -Path $outDir -Force | Out-Null
$rc = $null
robocopy $dist $outDir /E /NFL /NDL /NJH /NJS | Out-Null
$rc = $LASTEXITCODE
if ($rc -ge 8) {
    Write-Host "ERROR: robocopy failed (exit $rc)" -ForegroundColor Red
    exit $rc
}

$pkg = Get-Content (Join-Path $projectDir "package.json") -Raw | ConvertFrom-Json
$info = [ordered]@{
    version = $pkg.version
    builtAt = (Get-Date).ToUniversalTime().ToString("o")
    source  = $projectDir
}
$info | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $outDir "build-info.json") -Encoding ascii
Write-Host "Done. pc-builder v$($pkg.version) copied to public\builder" -ForegroundColor Green
exit 0
