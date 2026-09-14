# ============================================================
#  Aigen Studio - One-Click Start All
#  Starts ngrok, Ollama, ComfyUI, and Studio in one click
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
$NgrokCandidates = @(
    $NgrokExe,
    "$env:LOCALAPPDATA\ngrok\ngrok.exe",
    "$env:USERPROFILE\ngrok\ngrok.exe",
    "C:\ngrok\ngrok.exe"
) | Where-Object { $_ -and (Test-Path $_) } | Select-Object -First 1

# ---- Helpers ----
function IsUp([int]$port) {
    return [bool]((Get-NetTCPConnection -State Listen -LocalPort $port -EA SilentlyContinue))
}

function Start-Ngrok {
    # Query the local ngrok agent API for an existing tunnel to port 3000
    $existing = $null
    try {
        $t = Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 3 -EA Stop
        $existing = @($t.tunnels) | Where-Object { $_.proto -eq 'https' -and $_.config.addr -like '*:3000' } | Select-Object -First 1
    } catch { $existing = $null }

    if ($existing -and $existing.public_url) {
        Write-Output "  ngrok already running: $($existing.public_url)" -ForegroundColor DarkGray
        return
    }

    if (-not $NgrokCandidates) {
        Write-Output "  [!] ngrok not found - install via 'winget install ngrok' to enable public publishing." -ForegroundColor Yellow
        return
    }

    Write-Output "  Starting ngrok tunnel (http 3000)..." -ForegroundColor Cyan
    Start-Process -FilePath $NgrokCandidates -ArgumentList "http","3000","--log=stdout" -WindowStyle Hidden

    $url = $null
    for ($i=0; $i -lt 20 -and -not $url; $i++) {
        Start-Sleep 1
        try {
            $t = Invoke-RestMethod "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 3 -EA Stop
            $url = @($t.tunnels) | Where-Object { $_.proto -eq 'https' } | Select-Object -First 1 -ExpandProperty public_url
        } catch { }
    }
    if ($url) {
        Write-Output "  ngrok UP: $url" -ForegroundColor Green
    } else {
        Write-Output "  ngrok didn't come up - check authtoken (ngrok config check)." -ForegroundColor Yellow
    }
}

function Start-Ollama {
    if (IsUp 11434) { return }
    if (-not (Test-Path $OllamaExe)) { return }
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
    for ($i=0; $i -lt 15 -and -not (IsUp 11434); $i++) { Start-Sleep 1 }
}

function Start-ComfyUI {
    if (IsUp 8188) { return }
    if (-not $ComfyDir) { return }
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$ComfyDir\run_nvidia_gpu.bat`"" -WorkingDirectory $ComfyDir -WindowStyle Hidden
    for ($i=0; $i -lt 40 -and -not (IsUp 8188); $i++) { Start-Sleep 2 }
}

function Start-Studio {
    if (IsUp 3000) { return }
    $log = Join-Path $AppDir '.local\app.log'
    if (-not (Test-Path (Join-Path $AppDir '.local'))) { New-Item -ItemType Directory -Path (Join-Path $AppDir '.local') | Out-Null }
    $cmd = "set NODE_ENV=production && npm run start -- -H 0.0.0.0 >> `"$log`" 2>&1"
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$cmd`"" -WorkingDirectory $AppDir -WindowStyle Hidden
    for ($i=0; $i -lt 20 -and -not (IsUp 3000); $i++) { Start-Sleep 1 }
}

# ---- Start Everything ----
# ngrok first so the public tunnel is ready by the time Studio publishes
Start-Ngrok
Start-Ollama
Start-ComfyUI
Start-Studio

# ---- Open Browser ----
Start-Process "http://localhost:3000"
