# ============================================================
#  Aigen Studio - portable control panel (no external deps)
#  PowerShell is built into Windows 11 - this is the ONLY file
#  you need to manage Ollama, ComfyUI and the studio.
#  Usage: right-click -> "Run with PowerShell", or:
#         powershell -ExecutionPolicy Bypass -File launcher.ps1
# ============================================================
[CmdletBinding()]
param()

$ErrorActionPreference = 'SilentlyContinue'

# ---- Config ----
$AppDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$OllamaExe  = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
if (-not (Test-Path $OllamaExe)) { $OllamaExe = "$env:USERPROFILE\AppData\Local\Programs\Ollama\ollama.exe" }
$ComfyDirs  = @(
    "$env:LOCALAPPDATA\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "$AppDir\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "$env:USERPROFILE\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "F:\ComfyUI_windows_portable\run_nvidia_gpu.bat"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
$ComfyDir = if ($ComfyDirs) { Split-Path $ComfyDirs } else { '' }
$NgrokExe = (Get-Command ngrok -EA SilentlyContinue).Source
if (-not $NgrokExe) { $NgrokExe = "$env:LOCALAPPDATA\Microsoft\WinGet\Links\ngrok.exe" }

# ---- Helpers ----
function IsUp([int]$port) {
    return [bool]((Get-NetTCPConnection -State Listen -LocalPort $port -EA SilentlyContinue))
}
function StatusLine {
    $o = "DOWN"; if (IsUp 11434) { $o = "UP  " }
    $c = "DOWN"; if (IsUp 8188)  { $c = "UP  " }
    $a = "DOWN"; if (IsUp 3000)  { $a = "UP  " }
    $n = "DOWN"; if (Test-Path 'http://127.0.0.1:4040') { $n = "UP  " }
    Write-Host ("  Ollama(11434): $o    ComfyUI(8188): $c    Studio(3000): $a    ngrok(4040): $n")
}

function Start-Ngrok {
    $existing = $null
    try { $t = Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 3 -EA Stop; $existing = @($t.tunnels) | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1 } catch { $existing = $null }
    if ($existing -and $existing.public_url) { Write-Host "  ngrok already running: $($existing.public_url)" -ForegroundColor DarkGray; return }
    if (-not (Test-Path $NgrokExe)) { Write-Host "  [!] ngrok not found." -ForegroundColor Yellow; return }
    Write-Host "  Starting ngrok tunnel (http 3000)..." -ForegroundColor Cyan
    Start-Process -FilePath $NgrokExe -ArgumentList "http","3000" -WindowStyle Hidden
    $url = $null
    for ($i=0; $i -lt 20 -and -not $url; $i++) { Start-Sleep 1; try { $t = Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 3 -EA Stop; $url = @($t.tunnels) | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1 -ExpandProperty public_url } catch { } }
    if ($url) { Write-Host "  ngrok UP: $url" -ForegroundColor Green } else { Write-Host "  ngrok didn't come up." -ForegroundColor Yellow }
}

function Start-Ollama {
    if (IsUp 11434) { Write-Host "  Ollama already running." -ForegroundColor DarkGray; return }
    if (-not (Test-Path $OllamaExe)) { Write-Host "  [!] Ollama not found." -ForegroundColor Yellow; return }
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
    Write-Host "  Starting Ollama..." -ForegroundColor Cyan
    for ($i=0; $i -lt 15 -and -not (IsUp 11434); $i++) { Start-Sleep 1 }
    if (IsUp 11434) { Write-Host "  Ollama UP on 11434." -ForegroundColor Green } else { Write-Host "  Ollama didn't come up." -ForegroundColor Yellow }
}

function Start-ComfyUI {
    if (IsUp 8188) { Write-Host "  ComfyUI already running." -ForegroundColor DarkGray; return }
    if (-not $ComfyDir) { Write-Host "  [!] ComfyUI not found." -ForegroundColor Yellow; return }
    Write-Host "  Starting ComfyUI via $ComfyDir\run_nvidia_gpu.bat ..." -ForegroundColor Cyan
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$ComfyDir\run_nvidia_gpu.bat`"" -WorkingDirectory $ComfyDir -WindowStyle Hidden
    Write-Host "  Waiting for ComfyUI (first boot loads models)..." -ForegroundColor DarkCyan
    for ($i=0; $i -lt 40 -and -not (IsUp 8188); $i++) { Start-Sleep 2 }
    if (IsUp 8188) { Write-Host "  ComfyUI UP on 8188." -ForegroundColor Green } else { Write-Host "  ComfyUI didn't come up - check NVIDIA drivers / VC redist." -ForegroundColor Yellow }
}

function Start-Studio {
    if (IsUp 3000) { Write-Host "  Studio already running." -ForegroundColor DarkGray; return }
    $log = Join-Path $AppDir '.local\app.log'
    if (-not (Test-Path (Join-Path $AppDir '.local'))) { New-Item -ItemType Directory -Path (Join-Path $AppDir '.local') | Out-Null }
    Write-Host "  Starting Studio (production)..." -ForegroundColor Cyan
    $cmd = "set NODE_ENV=production && npm run start -- -H 0.0.0.0 >> `"$log`" 2>&1"
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$cmd`"" -WorkingDirectory $AppDir -WindowStyle Hidden
    for ($i=0; $i -lt 20 -and -not (IsUp 3000); $i++) { Start-Sleep 1 }
    if (IsUp 3000) { Write-Host "  Studio UP on 3000." -ForegroundColor Green } else { Write-Host "  Studio didn't come up - see $log" -ForegroundColor Yellow }
}

function Start-All {
    StatusLine
    Start-Ngrok
    Start-Ollama
    Start-ComfyUI
    Start-Studio
    Write-Host ""
    StatusLine
    Start-Process "http://localhost:3000"
}

function Stop-Ngrok {
    $p = (Get-NetTCPConnection -State Listen -LocalPort 4040 -EA SilentlyContinue).OwningProcess
    if ($p) { Stop-Process -Id $p -Force -EA SilentlyContinue; Write-Host "  ngrok stopped." -ForegroundColor Green } else { Write-Host "  ngrok not running." -ForegroundColor DarkGray }
}

function Stop-ComfyUI {
    $p = (Get-NetTCPConnection -State Listen -LocalPort 8188 -EA SilentlyContinue).OwningProcess
    if ($p) { Stop-Process -Id $p -Force -EA SilentlyContinue; Write-Host "  ComfyUI stopped." -ForegroundColor Green } else { Write-Host "  ComfyUI not running." -ForegroundColor DarkGray }
}

function Stop-Ollama {
    $p = (Get-NetTCPConnection -State Listen -LocalPort 11434 -EA SilentlyContinue).OwningProcess
    if ($p) { Stop-Process -Id $p -Force -EA SilentlyContinue; Write-Host "  Ollama stopped." -ForegroundColor Green } else { Write-Host "  Ollama not running." -ForegroundColor DarkGray }
}

function Stop-Studio {
    $p = (Get-NetTCPConnection -State Listen -LocalPort 3000 -EA SilentlyContinue).OwningProcess
    if ($p) { Stop-Process -Id $p -Force -EA SilentlyContinue; Write-Host "  Studio stopped." -ForegroundColor Green } else { Write-Host "  Studio not running." -ForegroundColor DarkGray }
}

function Stop-All {
    Stop-Ngrok
    Stop-ComfyUI
    Stop-Ollama
    Stop-Studio
}

# ---- Mode: non-interactive (piped/one-shot) launches everything ----
if ([Console]::IsInputRedirected) {
    Start-All
    exit
}

# ---- Main menu ----
while ($true) {
    Clear-Host
    Write-Host ""
    Write-Host "  ==============================" -ForegroundColor Cyan
    Write-Host "    AIGEN STUDIO - LAUNCHER" -ForegroundColor Cyan
    Write-Host "  ==============================" -ForegroundColor Cyan
    StatusLine
    Write-Host ""
    Write-Host "    1)  Start ALL   (ngrok + Ollama + ComfyUI + Studio)" 
    Write-Host "    2)  Start Ollama"
    Write-Host "    3)  Start ComfyUI"
    Write-Host "    4)  Start Studio"
    Write-Host "    5)  Stop ALL"
    Write-Host "    6)  Stop ComfyUI"
    Write-Host "    7)  Start ngrok"
    Write-Host "    0)  Exit"
    Write-Host ""
    $k = Read-Host "    Choose [0-7]"
    switch ($k) {
        '1' { Start-All }
        '2' { Start-Ollama }
        '3' { Start-ComfyUI }
        '4' { Start-Studio }
        '5' { Stop-All }
        '6' { Stop-ComfyUI }
        '7' { Start-Ngrok }
        '0' { Write-Host "  Goodbye."; break }
        default { Write-Host "  Invalid choice." }
    }
    Write-Host ""
    if ($k -ne '0') { Read-Host "  Press Enter to continue" }
}
