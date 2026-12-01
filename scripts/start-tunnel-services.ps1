# start-tunnel-services.ps1 - brings the aigen hosting services up at logon.
#
# WHY THIS EXISTS (2026-10-10): cloudflared and the comfy/ollama token proxies
# were started by hand (Start-Process). Every reboot silently killed
# aigen.pctechguy.app and the comfyui/ollama public hosts, and %TEMP% token
# files evaporated on Windows temp cleanup. This script is the scheduled-task
# replacement for that manual launch.
#
# WHAT IT DOES (idempotent - safe to run any time, at logon or by hand):
#   1. Ensures the token files exist in a STABLE dir (~\.aigen\tokens), not
#      %TEMP%. Existing tokens are never replaced; new ones are generated only
#      if BOTH the stable copy and the %TEMP% copy are gone. First run copies
#      the current %TEMP% tokens across so nothing that already points at them
#      breaks.
#   2. Copies the stable tokens back to the documented %TEMP% locations so any
#      script or doc that reads %TEMP%\*-tunnel-token.txt still works.
#   3. Starts cloudflared (tunnel aigen-studio) if no cloudflared process is
#      running.
#   4. Starts the comfy proxy (8189) and ollama proxy (11435) if their ports
#      are not already listening, passing the token via env var.
#
# SECRETS: token VALUES never touch git, the log, or this script. Only the
# sha256 prefix (arm) is printed so a human can confirm which token is armed.
# Tokens live in ~\.aigen\tokens\ (not in the repo, not in %TEMP%).
#
# Registered as a scheduled task (on-logon, 20s delay) by setup. See the task
# definition in .github/workflows/* or re-register with:
#   schtasks /Create /TN aigen-tunnel-services /SC ONLOGON /DELAY 0000:20 \
#     /TR "powershell.exe -NoProfile -ExecutionPolicy Bypass -File ..."
$ErrorActionPreference = 'Stop'

$tokenDir    = Join-Path $env:USERPROFILE '.aigen\tokens'
$logDir      = Join-Path $env:USERPROFILE '.aigen\proxies'
$taskFile    = Join-Path $PSScriptRoot 'start-tunnel-services.ps1'
$repoRoot    = Split-Path -Parent $PSScriptRoot
$nodeBin     = 'C:\Program Files\nodejs\node.exe'
$cloudflared = Join-Path $env:LOCALAPPDATA 'Programs\cloudflared\cloudflared.exe'
if (-not (Test-Path -LiteralPath $cloudflared)) {
  $cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
}
New-Item -ItemType Directory -Force -Path $tokenDir, $logDir | Out-Null

function Write-Log($msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssZ') $msg"
  Add-Content -Path (Join-Path $logDir 'start-tunnel-services.log') -Value $line
}

function Get-Arm([string]$token) {
  $sha = [System.Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($token))
  return -join ($sha[0..5] | ForEach-Object { $_.ToString('x2') })
}

# Is something actually accepting connections on a local port?
#
# MEASURED 2026-10-18: this replaced `Get-NetTCPConnection -State Listen`. That
# cmdlet DID NOT report listeners bound to 0.0.0.0 in this shell - it listed the
# comfy proxy (127.0.0.1:8189) but not the host TTS bridge (0.0.0.0:8187) nor the
# ollama proxy. So the script believed every 0.0.0.0 service was down and spawned
# a duplicate on every run; the duplicates died with EADDRINUSE (confirmed in
# host-tts.err.log) while the originals survived. A connect probe asks the only
# question that matters - is the port answering - and is bind-address agnostic.
function Test-Port([int]$Port) {
  $client = New-Object System.Net.Sockets.TcpClient
  try {
    $iar = $client.BeginConnect('127.0.0.1', $Port, $null, $null)
    if (-not $iar.AsyncWaitHandle.WaitOne(1000)) { return $false }
    $client.EndConnect($iar)  # throws if the connection was refused
    return $true
  } catch {
    return $false
  } finally {
    $client.Close()
  }
}

function Ensure-Token([string]$name) {
  $stable = Join-Path $tokenDir "$name.txt"
  $temp   = Join-Path $env:TEMP "$name.txt"
  if (Test-Path $stable) {
    $tok = [IO.File]::ReadAllText($stable).Trim()
    Write-Log "${name}: stable token present (arm $(Get-Arm $tok))"
  } elseif (Test-Path $temp) {
    $tok = [IO.File]::ReadAllText($temp).Trim()
    [IO.File]::WriteAllText($stable, $tok, (New-Object System.Text.UTF8Encoding($false)))
    Write-Log "${name}: migrated %TEMP% token to stable dir (arm $(Get-Arm $tok))"
  } else {
    $tok = -join (1..48 | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
    [IO.File]::WriteAllText($stable, $tok, (New-Object System.Text.UTF8Encoding($false)))
    Write-Log "${name}: no token anywhere - generated new one (arm $(Get-Arm $tok))"
  }
  [IO.File]::WriteAllText($temp, $tok, (New-Object System.Text.UTF8Encoding($false)))
  return $tok
}

Write-Log "=== start-tunnel-services run (from $taskFile) ==="

$comfyToken = Ensure-Token 'comfy-tunnel-token'
$ollaToken  = Ensure-Token 'ollama-tunnel-token'

# cloudflared: any live process wins - do not double-launch.
if (Get-Process -Name cloudflared -ErrorAction SilentlyContinue) {
  Write-Log 'cloudflared already running - skipping'
} else {
  Start-Process -FilePath $cloudflared -ArgumentList 'tunnel','run','aigen-studio' -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'cloudflared.out.log') `
    -RedirectStandardError  (Join-Path $logDir 'cloudflared.err.log')
  Write-Log 'cloudflared started (tunnel aigen-studio)'
}

# Proxies: connect-probe check so a half-started or orphaned process does not
# leave two listeners fighting for the same port. (Was Get-NetTCPConnection,
# which misses 0.0.0.0 listeners here - see Test-Port above.)
if (-not (Test-Port 8189)) {
  $env:AIGEN_COMFY_TUNNEL_TOKEN = $comfyToken
  Start-Process -FilePath $nodeBin -ArgumentList 'scripts\comfy-tunnel-proxy.cjs' -WorkingDirectory $repoRoot -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'comfy-proxy.out.log') `
    -RedirectStandardError  (Join-Path $logDir 'comfy-proxy.err.log')
  Write-Log 'comfy proxy started (8189)'
} else {
  Write-Log 'port 8189 already answering - comfy proxy skipped'
}

if (-not (Test-Port 11435)) {
  $env:AIGEN_OLLAMA_TUNNEL_TOKEN = $ollaToken
  $genieTokenFile = Join-Path $tokenDir 'genie-tunnel-token.txt'
  if (Test-Path -LiteralPath $genieTokenFile) {
    $env:AIGEN_GENIE_TUNNEL_TOKEN = (Get-Content -Raw -LiteralPath $genieTokenFile).Trim()
  }
  Start-Process -FilePath $nodeBin -ArgumentList 'scripts\ollama-tunnel-proxy.cjs' -WorkingDirectory $repoRoot -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'ollama-proxy.out.log') `
    -RedirectStandardError  (Join-Path $logDir 'ollama-proxy.err.log')
  Write-Log 'ollama proxy started (11435)'
} else {
  Write-Log 'port 11435 already answering - ollama proxy skipped'
}

# HOST TTS BRIDGE (Kokoro voiceover).
#
# WHY: the studio runs in a Linux container that has NO Python, so in-container
# Kokoro synthesis dies on `spawn python3 ENOENT`. The HOST has Python 3.11 with
# kokoro-onnx, so the engine runs here on 8187 and the container calls across,
# exactly like ComfyUI (8188) and Ollama (11434). See src/lib/tts.js.
#
# TOKEN: canonical copy lives in .env.local (TTS_BRIDGE_TOKEN). The host fallback
# file ~\.aigen\tts-bridge-token.txt is kept in sync because tts.js reads it when
# the env var is absent on a host-side `npm start`. It is also mirrored into the
# running container's /app/.local so an already-running container keeps working
# without a recreate. The VALUE is never logged; only its sha256 arm is.
function Get-EnvLocalVar([string]$name) {
  $envPath = Join-Path (Split-Path $PSScriptRoot -Parent) '.env.local'
  if (-not (Test-Path $envPath)) { return '' }
  foreach ($line in [IO.File]::ReadAllLines($envPath)) {
    if ($line -match "^\s*$([Regex]::Escape($name))=(.*)$") { return $Matches[1].Trim() }
  }
  return ''
}

$ttsTokenFile = Join-Path $env:USERPROFILE '.aigen\tts-bridge-token.txt'
$ttsToken = Get-EnvLocalVar 'TTS_BRIDGE_TOKEN'
if (-not $ttsToken -and (Test-Path $ttsTokenFile)) {
  $ttsToken = [IO.File]::ReadAllText($ttsTokenFile).Trim()
}
if (-not $ttsToken) {
  $ttsToken = -join (1..48 | ForEach-Object { '{0:x2}' -f (Get-Random -Maximum 256) })
  [IO.File]::WriteAllText($ttsTokenFile, $ttsToken, (New-Object System.Text.UTF8Encoding($false)))
  Write-Log "tts-bridge: no token in .env.local or $ttsTokenFile - generated a new one (arm $(Get-Arm $ttsToken))"
}
# Keep the host fallback file in step with the canonical value.
if ([IO.File]::ReadAllText($ttsTokenFile).Trim() -ne $ttsToken) {
  [IO.File]::WriteAllText($ttsTokenFile, $ttsToken, (New-Object System.Text.UTF8Encoding($false)))
  Write-Log "tts-bridge: refreshed host fallback file (arm $(Get-Arm $ttsToken))"
}

if (-not (Test-Port 8187)) {
  $env:TTS_BRIDGE_TOKEN = $ttsToken
  Start-Process -FilePath $nodeBin -ArgumentList 'scripts\host-tts-service.cjs' -WorkingDirectory $repoRoot -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $env:USERPROFILE '.aigen\host-tts.out.log') `
    -RedirectStandardError  (Join-Path $env:USERPROFILE '.aigen\host-tts.err.log')
  Write-Log "host TTS bridge started (8187, arm $(Get-Arm $ttsToken))"
} else {
  Write-Log 'port 8187 already answering - host TTS bridge skipped'
}

# Best-effort: mirror the token into a running container so an existing
# aigen_app keeps synthesising without a recreate. Skipped (and logged) when
# Docker is not up yet at logon - the env_file value covers the next recreate.
if ($ttsToken) {
  $containerUp = (& docker ps --filter 'name=aigen_app' --format '{{.Names}}' 2>$null) -contains 'aigen_app'
  if ($containerUp) {
    $ttsToken | & docker exec -i aigen_app sh -c 'cat > /app/.local/tts-bridge-token.txt' 2>$null
    if ($LASTEXITCODE -eq 0) { Write-Log 'tts-bridge: container token refreshed in /app/.local' }
    else { Write-Log 'tts-bridge: container token refresh FAILED (exit '$LASTEXITCODE')' }
  } else {
    Write-Log 'tts-bridge: aigen_app not running at logon - container token left to .env.local on next recreate'
  }
}

Start-Sleep -Seconds 3
Write-Log "post-run: 3000=$(Test-Port 3000) 8187=$(Test-Port 8187) 8189=$(Test-Port 8189) 11435=$(Test-Port 11435); cloudflared=$( [bool](Get-Process -Name cloudflared -ErrorAction SilentlyContinue) )"
Write-Log '=== done ==='

# Personal ChatGPT/Codex citation connection (Windows host; Docker uses host gateway).
& (Join-Path $PSScriptRoot 'start-codex-service.ps1')

