# ============================================================
#  PCTG START ALL - Bring the local studio origin and supporting services back up
#  Docker Desktop + compose stack, Ollama, ComfyUI,
#  Aigen Studio (local origin for the Vercel forwarder),
#  pc-builder PHP, Byparr, WebStorm.
#
#  The Vercel deployment forwards studio requests to this local app, so
#  starting only the supporting containers leaves both localhost and the
#  public studio unavailable. Cloudflare is restored by start-tunnel-services.
#
#  Byparr was added 2026-09-28: it is the anti-bot proxy that lets
#  pc-builder reach uk.pcpartpicker.com, so the live UK price/stock
#  evidence pass is dead without it.
#  Idempotent: services already up are skipped.
#  Logs to aigen\.local\service-control.log
# ============================================================
[CmdletBinding()]
param(
    [switch]$LocalStudio
)
$ErrorActionPreference = 'SilentlyContinue'
$LogFile = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\.local\service-control.log'
New-Item -ItemType Directory -Force -Path (Split-Path $LogFile) | Out-Null

function Log([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $line
  Add-Content -Path $LogFile -Value $line
}

function IsUp([int]$port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $attempt = $client.BeginConnect('127.0.0.1', $port, $null, $null)
    if (-not $attempt.AsyncWaitHandle.WaitOne(1000)) { return $false }
    $client.EndConnect($attempt)
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

$AppDir = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen'
$NgrokExe = (Get-Command ngrok -ErrorAction SilentlyContinue).Source
if (-not $NgrokExe) { $NgrokExe = "$env:LOCALAPPDATA\Microsoft\WinGet\Links\ngrok.exe" }
$OllamaExe = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
if (-not (Test-Path $OllamaExe)) { $OllamaExe = "$env:LOCALAPPDATA\Programs\Ollama\ollama app.exe" }
$ComfyBat = 'F:\ComfyUI_windows_portable\run_nvidia_gpu.bat'
$ComfyDir = Split-Path $ComfyBat
$PhpExe = 'C:\Users\simon\AppData\Local\Microsoft\WinGet\Packages\PHP.PHP.8.4_Microsoft.Winget.Source_8wekyb3d8bbwe\php.exe'
$BuilderDir = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder'
$WebStorm = 'C:\Program Files\JetBrains\WebStorm 2026.2.3\bin\webstorm64.exe'
$ComposeDir = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\deployment\self-hosted'
$ComposeServices = @(
  'aigen','matomo','matomo_db','listmonk','listmonk_db','activepieces','activepieces_worker',
  'ap_postgres','ap_redis','mixpost','mixpost_db','mixpost_redis','linkstack'
)

Log '==== START ALL SERVICES ===='

$ManagedTasks = @(
  'aigen-comfy-window-gate',
  'aigen-tunnel-services',
  'aigen-tunnel-services-user',
  'PCTG Byparr Price Proxy',
  'PCTG aigen workforce heartbeat',
  'PCTG aigen host GPU heartbeat'
)
foreach ($taskName in $ManagedTasks) {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($task -and $task.State -eq 'Disabled') {
    Enable-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue | Out-Null
    Log ("TASK enabled: {0}" -f $taskName)
  }
}

# --- 1. Docker Desktop (slowest to boot, start first) ---
if (-not (Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue)) {
  Log 'DOCKER Desktop starting...'
  Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe' -WindowStyle Hidden
  $ready = $false
  for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
    Start-Sleep -Seconds 2
    & docker info 2>$null | Out-Null
    if ($LASTEXITCODE -eq 0) { $ready = $true }
  }
  if ($ready) { Log 'DOCKER Desktop ready (engine responding).' }
  else { Log 'DOCKER Desktop still booting (engine not responding yet) - continuing.' }
} else { Log 'DOCKER Desktop already running - skipped.' }

# --- 2. Docker compose stack (explicit services, no 'aigen') ---
if (Get-Command docker -ErrorAction SilentlyContinue) {
  Push-Location $ComposeDir
  if (-not (Test-Path (Join-Path $ComposeDir 'docker-compose.yml'))) {
    Log 'DOCKER compose file missing - skipping compose up.'
  } else {
    Log ("DOCKER compose up -d for: " + ($ComposeServices -join ', '))
    & docker compose up -d $ComposeServices 2>&1 | ForEach-Object { Log ("  " + $_) }
    Log "DOCKER compose stack: $((& docker compose ps --services 2>$null) -join ', ')"
  }
  Pop-Location
}

# --- 3. Ollama (11434) ---
if (-not (IsUp 11434)) {
  Log 'OLLAMA starting (serve)...'
  # CORS for the Vercel-hosted studio probes (browser -> local Ollama).
  $env:OLLAMA_ORIGINS = 'https://aigen.pctechguy.app,http://localhost:3000,http://127.0.0.1:3000,https://studio.pctechguyonline.com'
  Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
  for ($i = 0; $i -lt 15 -and -not (IsUp 11434); $i++) { Start-Sleep 1 }
  if (IsUp 11434) { Log 'OLLAMA up on 11434.' } else { Log 'OLLAMA not responding yet.' }
} else {
  Log 'OLLAMA already up on 11434 - skipped.'
  Log "  NOTE: if the studio shows Ollama offline despite this, restart Ollama so OLLAMA_ORIGINS="$env:OLLAMA_ORIGINS" applies (browser CORS)."
}

# --- 4. Aigen Studio origin and Vercel forwarder ---
# The public Vercel deployment forwards studio requests to this local app.
# Confirm the origin before treating a public URL check as meaningful.
$AppUrl = 'https://aigen.pctechguy.app'

function Test-LocalApp {
  try {
    $r = Invoke-WebRequest -Uri 'http://127.0.0.1:3000/api/health' -UseBasicParsing -TimeoutSec 4
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

$localReady = $false
for ($i = 0; $i -lt 30 -and -not $localReady; $i++) {
  $localReady = Test-LocalApp
  if (-not $localReady) { Start-Sleep -Seconds 2 }
}
if ($localReady) {
  Log 'APP local Studio origin verified: http://127.0.0.1:3000/api/health (HTTP 200).'
} else {
  Log 'APP local Studio origin NOT reachable on :3000 - the Vercel forwarder will not reach this PC.'
}

function Test-AppUrl {
  try {
    $r = Invoke-WebRequest -Uri $AppUrl -UseBasicParsing -TimeoutSec 25 -MaximumRedirection 5
    return ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400)
  } catch { return $false }
}

if (Test-AppUrl) {
  Log "APP Vercel forwarder verified: $AppUrl (HTTP 200)."
} else {
  Log "APP on Vercel NOT reachable ($AppUrl) - check the deployment / internet."
}

if ($LocalStudio) {
  # --- 4b. Local dev tunnels (dev only) ---
  # Durable: Cloudflare tunnel -> https://studio.pctechguyonline.com (local Studio).
  # Fallback: ngrok http 3000 only if cloudflared is missing.
  $CloudflaredExe = Join-Path $env:LOCALAPPDATA 'Programs\cloudflared\cloudflared.exe'
  if (-not (Test-Path -LiteralPath $CloudflaredExe)) {
    $CloudflaredExe = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
  }
  if (Test-Path $CloudflaredExe) {
    $cfRun = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
      Where-Object { $_.CommandLine -match 'aigen-studio' }
    if (-not $cfRun) {
      Log 'CLOUDFLARED dev tunnel starting (studio.pctechguyonline.com)...'
      $cfLog = Join-Path (Split-Path $LogFile) 'cloudflared.log'
      Start-Process -FilePath $CloudflaredExe `
        -ArgumentList 'tunnel','--config',"$env:USERPROFILE\.cloudflared\config.yml",'run','aigen-studio' `
        -RedirectStandardOutput $cfLog -RedirectStandardError "$cfLog.err" -WindowStyle Hidden
      Start-Sleep -Seconds 10
      $cfUp = Get-CimInstance Win32_Process -Filter "Name='cloudflared.exe'" -ErrorAction SilentlyContinue |
        Where-Object { $_.CommandLine -match 'aigen-studio' }
      if ($cfUp) { Log 'CLOUDFLARED dev tunnel up (aigen-studio).' }
      else { Log 'CLOUDFLARED dev tunnel not running - check .local\cloudflared.log' }
    } else { Log 'CLOUDFLARED dev tunnel already running - skipped.' }
  } elseif (-not (IsUp 4040)) {
    Log 'NGROK dev tunnel starting (http 3000 - FALLBACK, cloudflared missing)...'
    Start-Process -FilePath $NgrokExe -ArgumentList 'http','3000' -WindowStyle Hidden
    Start-Sleep -Seconds 8
    if (IsUp 4040) { Log 'NGROK up on 4040.' } else { Log 'NGROK api not responding yet (tunnel usually ok).' }
  } else { Log 'NGROK already up on 4040 - skipped.' }
}

# --- 5. ComfyUI (8188) ---
if (-not (IsUp 8188)) {
  Log 'COMFYUI starting...'
  Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$ComfyBat`"" -WorkingDirectory $ComfyDir -WindowStyle Hidden
  for ($i = 0; $i -lt 60 -and -not (IsUp 8188); $i++) { Start-Sleep 2 }
  if (IsUp 8188) { Log 'COMFYUI up on 8188.' } else { Log 'COMFYUI still booting.' }
} else { Log 'COMFYUI already up on 8188 - skipped.' }

# Restore the host tunnel, proxy, and TTS processes managed by the logon task.
$TunnelTaskScript = Join-Path $PSScriptRoot 'start-tunnel-services.ps1'
if (Test-Path -LiteralPath $TunnelTaskScript) {
  Log 'HOST services starting (tunnels, local proxies, TTS)...'
  & powershell.exe -NoProfile -ExecutionPolicy Bypass -File $TunnelTaskScript 2>&1 | ForEach-Object { Log ("  " + $_) }
}

# --- 6. Optional local Node dev server ---
if ($LocalStudio) {
  # Dev-only: local node server on :3000 (direct node.exe, bypass npm shim).
  if (-not (IsUp 3000)) {
    Log 'AIGEN Studio starting (node server.js - LOCAL DEV MODE)...'
    $log = Join-Path $AppDir '.local\app.log'
    Start-Process -FilePath 'C:\Program Files\nodejs\node.exe' -ArgumentList 'server.js' -WorkingDirectory $AppDir -WindowStyle Hidden
    for ($i = 0; $i -lt 20 -and -not (IsUp 3000); $i++) { Start-Sleep 1 }
    if (IsUp 3000) { Log 'AIGEN Studio (dev) up on 3000.' } else { Log 'AIGEN Studio (dev) not responding yet - check .local\app.log' }
  } else { Log 'AIGEN Studio (dev) already up on 3000 - skipped.' }
} else {
  Log 'AIGEN Studio: Docker origin is managed above; local Node dev server skipped (pass -LocalStudio for development).'
}

# --- 7. pc-builder local PHP dev server (8124) ---
if (-not (IsUp 8124)) {
  Log 'PC-BUILDER PHP server starting (127.0.0.1:8124)...'
  Start-Process -FilePath $PhpExe -ArgumentList '-S','127.0.0.1:8124','-t','public' -WorkingDirectory $BuilderDir -WindowStyle Hidden
  for ($i = 0; $i -lt 10 -and -not (IsUp 8124); $i++) { Start-Sleep 1 }
  if (IsUp 8124) { Log 'PC-BUILDER PHP up on 8124.' } else { Log 'PC-BUILDER PHP not responding yet.' }
} else { Log 'PC-BUILDER PHP already up on 8124 - skipped.' }

# --- 8. Byparr anti-bot proxy (8191) - pc-builder live price/stock evidence ---
#
# Added 2026-09-28 (boss: "ensure byparr starts when PCTG START ALL is launched").
# Byparr is the only way pc-builder can reach uk.pcpartpicker.com, so the live
# price/stock pass is dead without it.
#
# A missing listener is safe to launch. If the listener exists but /health
# times out, leave it running: an active browser render can block health checks.
# When health responds, probe /v1 with the same timeout as the PC Builder caller.
$ByparrLauncher = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder\scripts\launch-byparr.ps1'
$ByparrPort = 8191

function Test-ByparrHealth {
  if (-not (IsUp $ByparrPort)) { return $false }
  try {
    $r = Invoke-WebRequest -Uri "http://127.0.0.1:$ByparrPort/health" -UseBasicParsing -TimeoutSec 10
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

if (-not (Test-Path -LiteralPath $ByparrLauncher)) {
  Log 'BYPARR launcher script missing - price refresh will not work.'
} elseif (IsUp $ByparrPort) {
  if (Test-ByparrHealth) {
    Log "BYPARR already healthy on $ByparrPort - skipped."
    try {
      $probe = @{ cmd = 'request.get'; url = 'https://example.com'; max_timeout = 25000 } | ConvertTo-Json
      $r = Invoke-WebRequest -Uri "http://127.0.0.1:$ByparrPort/v1" -Method POST -ContentType 'application/json' -Body $probe -UseBasicParsing -TimeoutSec 130
      $st = ($r.Content | ConvertFrom-Json).status
      if ($st -eq 'ok') {
        Log 'BYPARR functional probe ok.'
      } else {
        Log "BYPARR health ok but render probe returned '$st' - inspect it before restarting."
      }
    } catch {
      Log 'BYPARR functional probe did not finish within 130 seconds or returned invalid JSON; leaving the listener running.'
    }
  } else {
    Log 'BYPARR listener is present but /health did not answer; leaving it running in case a browser render is active.'
  }
} else {
  Log "BYPARR listener absent on $ByparrPort - launching."
  Start-Process -FilePath 'powershell.exe' `
    -ArgumentList '-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', "`"$ByparrLauncher`"" `
    -WindowStyle Hidden
  for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep 2
    if (Test-ByparrHealth) { break }
  }
  if (Test-ByparrHealth) { Log "BYPARR up on $ByparrPort." }
  else { Log "BYPARR still not answering /health on $ByparrPort - price refresh unavailable until it is up." }
}

# --- 9. WebStorm IDE (aigen project) ---
if (-not (Get-Process webstorm64 -ErrorAction SilentlyContinue)) {
  Log 'WEBSTORM launching (aigen project)...'
  # The Boss's rule is that nothing this script starts shows a console window.
  # WebStorm is a GUI app so -WindowStyle Hidden does not apply to it directly,
  # but the launcher is jetbrains64.exe, a console-subsystem binary: without the
  # flag it flashes a black console rectangle while the IDE boots. Harmless once,
  # but this script runs unattended and it is exactly the popup being reported.
  Start-Process -FilePath $WebStorm -ArgumentList '"C:\Users\simon\OneDrive\PCTECHGUY\aigen"' -WindowStyle Hidden
} else { Log 'WEBSTORM already running - skipped.' }

Log 'All services started.'
