# ============================================================
#  PCTG STOP ALL - Completely stop everything local
#  Aigen Studio (dev node server, if running), WebStorm, ComfyUI,
#  cloudflared/ngrok dev tunnels, Ollama, Docker
#  (compose stack + Docker Desktop + WSL VM), pc-builder PHP.
#
#  The production app (aigen.pctechguy.app) lives on Vercel and is
#  NOT affected by this - it only stops LOCAL services.
#
#  Safe to re-run. Use -DryRun to preview without stopping.
#  Logs to aigen\.local\service-control.log
# ============================================================
param([switch]$DryRun)

$ErrorActionPreference = 'SilentlyContinue'
$LogFile = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\.local\service-control.log'
New-Item -ItemType Directory -Force -Path (Split-Path $LogFile) | Out-Null

function Log([string]$msg) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $msg
  Write-Host $line
  Add-Content -Path $LogFile -Value $line
}

function Kill-Cmd([string]$filter, [string]$label) {
  $procs = Get-CimInstance Win32_Process -Filter "Name='$filter'" |
    Where-Object { $_.CommandLine -match $label }
  foreach ($p in $procs) {
    Log ("STOP  {0} (PID {1}) - {2}" -f $filter, $p.ProcessId, $p.CommandLine.Substring(0, [Math]::Min(90, $p.CommandLine.Length)))
    if (-not $DryRun) { Stop-Process -Id $p.ProcessId -Force -ErrorAction SilentlyContinue }
  }
  if (-not $procs) { Log ("STOP  {0} - nothing running ({1})" -f $filter, $label) }
}

function Kill-Named([string[]]$names, [string]$label) {
  foreach ($n in $names) {
    $procs = Get-Process -Name $n -ErrorAction SilentlyContinue
    foreach ($p in $procs) {
      Log ("STOP  {0} (PID {1}) - {2}" -f $n, $p.Id, $label)
      if (-not $DryRun) { Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue }
    }
    if (-not $procs) { Log ("STOP  {0} - nothing running" -f $n) }
  }
}

function Kill-Tree([string]$filter, [string]$label) {
  $procs = Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -match $filter }
  foreach ($p in $procs) {
    Log ("STOP TREE {0} (PID {1}) - {2}" -f $label, $p.ProcessId, $p.Name)
    if (-not $DryRun) { & taskkill.exe /PID $p.ProcessId /T /F 2>&1 | Out-Null }
  }
  if (-not $procs) { Log ("STOP TREE {0} - nothing running" -f $label) }
}

$ManagedTasks = @(
  'aigen-comfy-window-gate',
  'aigen-tunnel-services',
  'aigen-tunnel-services-user',
  'PCTG Byparr Price Proxy',
  'PCTG aigen workforce heartbeat',
  'PCTG aigen host GPU heartbeat'
)

Log '==== STOP ALL SERVICES ===='
if ($DryRun) { Log 'DRY RUN - preview only, nothing was stopped.' }

# Pause scheduled launchers first so they cannot race the process cleanup.
foreach ($taskName in $ManagedTasks) {
  $task = Get-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
  if ($task) {
    Log ("TASK  stop and disable: {0}" -f $taskName)
    if (-not $DryRun) {
      Stop-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue
      Disable-ScheduledTask -TaskName $taskName -ErrorAction SilentlyContinue | Out-Null
    }
  }
}

# 1. Aigen Studio node server + Next.js children (port 3000 / 3443)
Kill-Cmd 'node.exe' 'server\.js|(WebstormProjects|PCTECHGUY)\\aigen'

# 2. WebStorm IDE (main + stdioMcpServer child)
Kill-Named @('webstorm64') 'WebStorm IDE'

# 3. ComfyUI (F:\ComfyUI_windows_portable python)
Kill-Cmd 'python.exe' 'ComfyUI'
Kill-Tree 'ComfyUI\\main.py' 'ComfyUI process tree'

# 4. Cloudflare tunnel (aigen-studio) then ngrok tunnel (publicBaseUrl fallback)
Kill-Cmd 'cloudflared.exe' 'aigen-studio'
Kill-Named @('ngrok') 'ngrok tunnel'
Kill-Tree 'comfy-tunnel-proxy\\.cjs|ollama-tunnel-proxy\\.cjs|host-tts-service\\.cjs|host-bridge\\loop\\.ps1' 'Aigen host services'

# 5. Ollama (tray app + serve)
Kill-Named @('ollama app', 'ollama') 'Ollama'
Kill-Tree 'ollama(\\.exe)?\s+serve' 'Ollama server'

# Byparr runs outside the Aigen repository and is launched by its own task.
Kill-Tree 'C:\\Program Files\\Python311\\Scripts\\uv\.exe.*main\.py|Byparr.*playwright' 'Byparr'

# 6. pc-builder local PHP dev server (127.0.0.1:8124)
Kill-Cmd 'php.exe' '8124'

# 7. Docker self-hosted stack (compose project 'aigen', excludes the
#    'aigen' service - host Studio owns port 3000)
if (-not $DryRun) {
  Push-Location 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\deployment\self-hosted'
  Log 'DOCKER compose down (self-hosted stack)'
  & docker compose down --remove-orphans 2>&1 | ForEach-Object { Log ("  " + $_) }
  Pop-Location
} else {
  Log 'DOCKER compose down - would stop self-hosted stack (DryRun)'
}

# 8. Docker Desktop (backend, build, agent, UI) then WSL VM
Kill-Named @('Docker Desktop', 'com.docker.backend', 'com.docker.build', 'docker-agent') 'Docker Desktop'
if (-not $DryRun) {
  Log 'STOP  wsl --shutdown (full VM stop)'
  & wsl --shutdown
} else {
  Log 'STOP  wsl --shutdown - would shut down WSL VM (DryRun)'
}

Log 'All services stopped. Use START ALL to bring everything back.'
