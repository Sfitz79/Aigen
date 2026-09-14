# ============================================================
#  Aigen Studio - Restart Services (desktop shortcut)
#  Kills ALL pipeline processes (ngrok, Ollama, ComfyUI, Studio)
#  then restarts ONLY ComfyUI, Ollama and the Aigen Studio.
#  ngrok is intentionally NOT restarted (it keeps its tunnel URL).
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

# ---- Helpers ----
function IsUp([int]$port) {
    return [bool]((Get-NetTCPConnection -State Listen -LocalPort $port -EA SilentlyContinue))
}

function Stop-Port([int]$port, [string]$name) {
    $p = (Get-NetTCPConnection -State Listen -LocalPort $port -EA SilentlyContinue).OwningProcess
    if ($p) {
        Stop-Process -Id $p -Force -EA SilentlyContinue
        Write-Host "  $name stopped (PID $p)." -ForegroundColor Green
    } else {
        Write-Host "  $name not running." -ForegroundColor DarkGray
    }
}

function Start-Ollama {
    if (IsUp 11434) { return }
    if (-not (Test-Path $OllamaExe)) { Write-Host "  [!] Ollama not found." -ForegroundColor Yellow; return }
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
    for ($i=0; $i -lt 15 -and -not (IsUp 11434); $i++) { Start-Sleep 1 }
    if (IsUp 11434) { Write-Host "  Ollama UP on 11434." -ForegroundColor Green } else { Write-Host "  Ollama didn't come up." -ForegroundColor Yellow }
}

function Start-ComfyUI {
    if (IsUp 8188) { return }
    if (-not $ComfyDir) { Write-Host "  [!] ComfyUI not found." -ForegroundColor Yellow; return }
    Write-Host "  Starting ComfyUI via $ComfyDir\run_nvidia_gpu.bat ..." -ForegroundColor Cyan
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$ComfyDir\run_nvidia_gpu.bat`"" -WorkingDirectory $ComfyDir -WindowStyle Hidden
    Write-Host "  Waiting for ComfyUI (first boot loads models)..." -ForegroundColor DarkCyan
    for ($i=0; $i -lt 40 -and -not (IsUp 8188); $i++) { Start-Sleep 2 }
    if (IsUp 8188) { Write-Host "  ComfyUI UP on 8188." -ForegroundColor Green } else { Write-Host "  ComfyUI didn't come up - check NVIDIA drivers / VC redist." -ForegroundColor Yellow }
}

function Start-Studio {
    if (IsUp 3000) { return }
    $log = Join-Path $AppDir '.local\app.log'
    if (-not (Test-Path (Join-Path $AppDir '.local'))) { New-Item -ItemType Directory -Path (Join-Path $AppDir '.local') | Out-Null }
    Write-Host "  Starting Studio (production)..." -ForegroundColor Cyan
    $cmd = "set NODE_ENV=production && npm run start -- -H 0.0.0.0 >> `"$log`" 2>&1"
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$cmd`"" -WorkingDirectory $AppDir -WindowStyle Hidden
    for ($i=0; $i -lt 20 -and -not (IsUp 3000); $i++) { Start-Sleep 1 }
    if (IsUp 3000) { Write-Host "  Studio UP on 3000." -ForegroundColor Green } else { Write-Host "  Studio didn't come up - see $log" -ForegroundColor Yellow }
}

# ---- Restart all pipeline processes ----
Write-Host "============================================" -ForegroundColor Cyan
Write-Host "  AIGEN STUDIO - RESTART SERVICES" -ForegroundColor Cyan
Write-Host "============================================" -ForegroundColor Cyan
Write-Host ""

Write-Host "Killing ALL pipeline processes..." -ForegroundColor Yellow
Stop-Port 4040 "ngrok"
Stop-Port 11434 "Ollama"
Stop-Port 8188 "ComfyUI"
Stop-Port 3000 "Studio"
# Give processes a moment to fully release ports / VRAM
Start-Sleep 3

Write-Host ""
Write-Host "Restarting ComfyUI, Ollama and Studio..." -ForegroundColor Cyan
Start-Ollama
Start-ComfyUI
Start-Studio

Write-Host ""
Write-Host "Done. Restart summary:" -ForegroundColor Green
$o = "UP  "; if (-not (IsUp 11434)) { $o = "DOWN" }
$c = "UP  "; if (-not (IsUp 8188))  { $c = "DOWN" }
$a = "UP  "; if (-not (IsUp 3000))  { $a = "DOWN" }
$n = "UP  "; if (-not (Test-Path 'http://127.0.0.1:4040')) { $n = "DOWN" }
Write-Host "  Ollama(11434): $o    ComfyUI(8188): $c    Studio(3000): $a    ngrok(4040): $n"

Read-Host "`nPress Enter to close"
