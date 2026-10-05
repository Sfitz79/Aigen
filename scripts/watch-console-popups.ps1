# Watch for processes that open a visible console window, and record who
# started them. Popups are transient - they flash and close - so polling misses
# them and the only way to catch one is to watch process CREATION.
#
# Run detached and hidden:
#   powershell -ExecutionPolicy Bypass -File scripts\watch-console-popups.ps1
#
# Logs to %TEMP%\pctg\popup-watch.log, one line per suspicious creation.
# Read it with:  powershell -File scripts\watch-console-popups.ps1 -Report

param([switch]$Report)

$ErrorActionPreference = 'SilentlyContinue'
$dir = Join-Path $env:TEMP 'pctg'
$log = Join-Path $dir 'popup-watch.log'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

if ($Report) {
  if (Test-Path $log) { Get-Content $log -Tail 60 } else { "no log at $log" }
  return
}

# A new console on a desktop is spawned with one of these. node.exe and
# php.exe count because both are console-subsystem apps that flash a window when
# started from a scheduled task or a service without CREATE_NO_WINDOW.
$CONSOLE = '^(cmd|conhost|powershell|pwsh|WindowsTerminal|node|php|python|ollama|wscript|cscript)\.exe$'

# WMI process-start trace. Polling Get-Process cannot see a window that opens and
# closes in under a second; Register-CimIndicationEvent sees every creation.
$seen = @{}
$null = Register-CimIndicationEvent -Query "SELECT * FROM Win32_ProcessStartTrace" -SourceIdentifier PCTGPopupWatch -Action {
  $e = $Event.SourceEventArgs.NewEvent
  $name = [System.IO.Path]::GetFileName($e.ProcessName)
  if ($name -notmatch $CONSOLE) { return }

  $line = "[{0}] START pid={1} {2} ppid={3}" -f (Get-Date -Format 'HH:mm:ss'), $e.ProcessID, $name, $e.ParentProcessID

  # Resolve the parent so the log says WHO opened it, not just what appeared.
  #
  # The parent may already be gone by the time the event fires (a short-lived
  # cmd.exe that spawned a conhost and exited), so a live CIM lookup returns
  # null and the log says "parent=?" - which is the single most useful field.
  #
  # Windows keeps recently-terminated PIDs queryable for a while, so a short
  # retry loop recovers the command line instead of giving up immediately.
  $parentName = '?'
  $parentCmd = ''
  for ($attempt = 0; $attempt -lt 5; $attempt++) {
    try {
      $p = Get-CimInstance Win32_Process -Filter "ProcessId=$($e.ParentProcessID)" -ErrorAction Stop
      if ($p) {
        $parentName = $p.Name
        $parentCmd = (($p.CommandLine -replace '\s+', ' ') -replace '^.{0,200}')
        break
      }
    } catch { }
    Start-Sleep -Milliseconds 300
  }
  $line += " parent=$parentName parentCmd=[$parentCmd]"
  Add-Content -Path $log -Value $line
}

Set-Content $log "=== popup watch started $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ===" -ErrorAction SilentlyContinue
Add-Content $log "watching Win32_ProcessStartTrace for: $CONSOLE"
# Nothing to do but wait; the event handler does the logging.
while ($true) { Start-Sleep -Seconds 30 }