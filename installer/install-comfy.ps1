param(
  [string]$FallbackUrl = "https://pctechguy.app",
  [switch]$NoPrompt
)

$ErrorActionPreference = 'Continue'

function Ask($q) {
  if ($NoPrompt) { return $true }
  $a = Read-Host "$q [Y/N]"
  return $a -match '^(y|yes)$'
}

$destRoot = Join-Path $env:LOCALAPPDATA "ComfyUI_windows_portable"
$existing = @()

foreach ($cand in @($destRoot, (Join-Path $env:USERPROFILE "ComfyUI_windows_portable"), "F:\ComfyUI_windows_portable")) {
  if (Test-Path (Join-Path $cand "ComfyUI")) { $existing += $cand }
}

if ($existing.Count -gt 0) {
  $src = $existing[0]
  Write-Host "Found existing ComfyUI portable at: $src"
  if ($src -eq $destRoot) { Write-Host "ComfyUI OK - already installed in $destRoot"; exit 0 }
  if (Ask "ComfyUI is already on this machine (not in app install dir). Use it as-is?" ) {
    Write-Host "OK - Aigen Studio launcher will auto-detect it. Nothing to download."
    exit 0
  }
  exit 0
}

if (-not (Ask "ComfyUI not found. Download ComfyUI_windows_portable (~2-3 GB zip) and install it?")) {
  Write-Host "Skipping ComfyUI. Install it manually later; the app will still run for text/marketing."
  exit 0
}

$tmp = Join-Path $env:TEMP "aigen-comfy-download"
New-Item -ItemType Directory -Force -Path $tmp | Out-Null

# 7-Zip for extracting the .7z
if (-not (Get-Command 7z -ErrorAction SilentlyContinue)) {
  Write-Host "Installing 7-Zip via winget..."
  winget install --id 7zip.7zip -e --silent --accept-source-agreements --accept-package-agreements | Out-Null
  $env:Path = [System.Environment]::GetEnvironmentVariable("Path", "Machine") + ";" + [System.Environment]::GetEnvironmentVariable("Path", "User")
}
$7z = (Get-Command 7z -ErrorAction SilentlyContinue).Source
if (-not $7z) { $7z = "C:\Program Files\7-Zip\7z.exe" }
if (-not (Test-Path $7z)) { Write-Host "[ERROR] 7-Zip not found - cannot extract ComfyUI."; exit 1 }

# Resolve download URL: prefer official GitHub release, fall back to FallbackUrl
$url = ""
try {
  $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/Comfy-Org/ComfyUI_windows_portable/releases/latest" -TimeoutSec 30
  $asset = $rel.assets | Where-Object { $_.name -match 'nvidia' -and $_.name -match 'cu12' } | Select-Object -First 1
  if (-not $asset) { $asset = $rel.assets | Where-Object { $_.name -match 'nvidia' } | Select-Object -First 1 }
  if (-not $asset) { $asset = $rel.assets | Select-Object -First 1 }
  if ($asset) { $url = $asset.browser_download_url }
} catch {
  Write-Host "  GitHub release lookup failed: $($_.Exception.Message)"
}

$zip = Join-Path $tmp "ComfyUI_windows_portable.7z"
$usedFallback = $false
if (-not $url -or -not (Test-Path $zip)) {
  $url = "$FallbackUrl/ComfyUI_windows_portable.7z"
  $usedFallback = $true
}

Write-Host "Downloading ComfyUI portable..."
Write-Host "  $url"
if ($usedFallback) { Write-Host "  (using fallback mirror $FallbackUrl)" }

try {
  curl.exe -L -o $zip $url --progress-bar
  if (-not (Test-Path $zip) -or (Get-Item $zip).Length -lt 10MB) { throw "Download failed or file too small" }
} catch {
  if (-not $usedFallback) {
    Write-Host "  GitHub download failed - trying fallback mirror..."
    $url = "$FallbackUrl/ComfyUI_windows_portable.7z"
    curl.exe -L -o $zip $url --progress-bar
  }
  if (-not (Test-Path $zip) -or (Get-Item $zip).Length -lt 10MB) {
    Write-Host "[ERROR] ComfyUI download failed from both sources."
    exit 1
  }
}

Write-Host "Extracting..."
& $7z x $zip "-o$destRoot" -y | Out-Null

if (Test-Path (Join-Path $destRoot "ComfyUI")) {
  Write-Host "ComfyUI installed to $destRoot"
} else {
  Write-Host "[warn] Extraction finished but ComfyUI folder not found - check manually."
}
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
