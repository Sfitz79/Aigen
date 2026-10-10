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
$nodeBin     = 'C:\Program Files\nodejs\node.exe'
$cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
New-Item -ItemType Directory -Force -Path $tokenDir, $logDir | Out-Null

function Write-Log($msg) {
  $line = "$(Get-Date -Format 'yyyy-MM-ddTHH:mm:ssZ') $msg"
  Add-Content -Path (Join-Path $logDir 'start-tunnel-services.log') -Value $line
}

function Get-Arm([string]$token) {
  $sha = [System.Security.Cryptography.SHA256]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($token))
  return -join ($sha[0..5] | ForEach-Object { $_.ToString('x2') })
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

# Proxies: port-based check so a half-started or orphaned process does not
# leave two listeners fighting for the same port.
$listening = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort)

if ($listening -notcontains 8189) {
  $env:AIGEN_COMFY_TUNNEL_TOKEN = $comfyToken
  Start-Process -FilePath $nodeBin -ArgumentList 'scripts\comfy-tunnel-proxy.cjs' -WorkingDirectory 'C:\Users\simon\WebstormProjects\aigen' -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'comfy-proxy.out.log') `
    -RedirectStandardError  (Join-Path $logDir 'comfy-proxy.err.log')
  Write-Log 'comfy proxy started (8189)'
} else {
  Write-Log 'port 8189 already listening - comfy proxy skipped'
}

if ($listening -notcontains 11435) {
  $env:AIGEN_OLLAMA_TUNNEL_TOKEN = $ollaToken
  Start-Process -FilePath $nodeBin -ArgumentList 'scripts\ollama-tunnel-proxy.cjs' -WorkingDirectory 'C:\Users\simon\WebstormProjects\aigen' -WindowStyle Hidden `
    -RedirectStandardOutput (Join-Path $logDir 'ollama-proxy.out.log') `
    -RedirectStandardError  (Join-Path $logDir 'ollama-proxy.err.log')
  Write-Log 'ollama proxy started (11435)'
} else {
  Write-Log 'port 11435 already listening - ollama proxy skipped'
}

Start-Sleep -Seconds 3
$now = @(Get-NetTCPConnection -State Listen -ErrorAction SilentlyContinue | Select-Object -ExpandProperty LocalPort)
Write-Log "post-run listeners: 3000=$(($now -contains 3000)) 8189=$(($now -contains 8189)) 11435=$(($now -contains 11435)); cloudflared=$( [bool](Get-Process -Name cloudflared -ErrorAction SilentlyContinue) )"
Write-Log '=== done ==='