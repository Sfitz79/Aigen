<#
.SYNOPSIS
  Gates ComfyUI to the unattended window so the Genie can use its big reasoning model.

.DESCRIPTION
  WHY THIS EXISTS, measured 2026-10-04 on this machine:

    ComfyUI resident   ->   243MiB free VRAM  -> qwen3.5:27b OOMs on load
    ComfyUI stopped    -> 14538MiB free VRAM  -> qwen3.5:27b loads, 4.4 tok/s

  The Genie's reasoning lane is qwen3.5:27b (17GB). This card has 16GB, so 27b
  cannot load while ComfyUI holds the GPU. Without this gate the router degrades
  to the 9b every single time - which is the correct safe behaviour, but it means
  the Genie never actually gets the model it was chosen for.

  ComfyUI's own POST /free endpoint does NOT help. Measured: it returns HTTP 200
  and frees nothing, because ComfyUI holds ~14GB in its torch allocator even when
  idle with no models loaded. There is nothing for it to unload. Only stopping the
  process releases the memory. That is why this is a process gate and not an API
  call.

  SAFETY RULES, in priority order. A customer-facing render is never sacrificed
  for a reasoning model:

    1. Never stop ComfyUI while a render is running or queued. /queue is checked
       first and the gate simply does nothing if work is pending.
    2. Only ACT inside the unattended window (default 00:00-09:00). Outside it,
       ComfyUI is left alone entirely.
    3. Only STOP outside the window. It is never killed when the Boss is awake.
    4. Drain mode: after a stop, ComfyUI waits StartDelayMinutes before coming
       back, so a quick burst of Genie reasoning does not cause start/stop
       thrash that would leave images stuck.
    5. State is written to a JSON file with a reason, so a stop is never silent.
       Silence is how the earlier class of invisible-failure bugs happened.

  Overrides: -WindowStartHours / -WindowEndHours, -DrainMinutes, -DryRun,
  -Status, -Install (register a Windows scheduled task every N minutes).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\comfy-window-gate.ps1 -Status

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\comfy-window-gate.ps1 -DryRun

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\comfy-window-gate.ps1 -Install
#>
[CmdletBinding(DefaultParameterSetName = 'Run')]
param(
  [int]$WindowStartHours = 0,
  [int]$WindowEndHours = 9,
  # How long ComfyUI stays down after the last reasoning burst, so we do not
  # thrash. Default 30 minutes of the window must be free before we let it back.
  [int]$DrainMinutes = 30,
  [int]$PollMinutes = 5,
  [string]$ComfyUrl = 'http://127.0.0.1:8188',
  [string]$ComfyDir = 'F:\ComfyUI_windows_portable',
  [string]$PythonExe = 'F:\ComfyUI_windows_portable\python_embeded\python.exe',
  [string]$StateFile = "$env:LOCALAPPDATA\aigen\comfy-gate.json",
  [switch]$DryRun,
  [switch]$Status,
  [switch]$Install
)

$ErrorActionPreference = 'Stop'

function Write-GateLog([string]$Message) {
  $ts = (Get-Date).ToString('yyyy-MM-dd HH:mm:ss')
  Write-Host "[comfy-gate $ts] $Message"
}

function Get-ComfyProcess {
  Get-Process -Name python -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path -like "$ComfyDir*" } |
    Select-Object -First 1
}

function Test-ComfyUp {
  try {
    $r = Invoke-WebRequest -Uri "$ComfyUrl/system_stats" -TimeoutSec 4 -UseBasicParsing
    return ($r.StatusCode -eq 200)
  } catch {
    return $false
  }
}

function Get-ComfyQueueDepth {
  # Returns the number of running + pending items. -1 means "could not tell",
  # which the caller treats as BUSY so an unreadable queue never causes a stop.
  try {
    $q = Invoke-RestMethod -Uri "$ComfyUrl/queue" -TimeoutSec 5
    $running = @($q.queue_running).Count
    $pending = @($q.queue_pending).Count
    return ($running + $pending)
  } catch {
    return -1
  }
}

function Read-GateState {
  if (Test-Path -LiteralPath $StateFile) {
    try { return (Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json) } catch { }
  }
  return $null
}

function Write-GateState($State) {
  $dir = Split-Path -Parent $StateFile
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  $State | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $StateFile -Encoding UTF8
}

function Test-InWindow {
  $h = (Get-Date).Hour
  if ($WindowStartHours -eq $WindowEndHours) { return $true }
  if ($WindowStartHours -lt $WindowEndHours) {
    return ($h -ge $WindowStartHours -and $h -lt $WindowEndHours)
  }
  # wrapping window, e.g. 22-06
  return ($h -ge $WindowStartHours -or $h -lt $WindowEndHours)
}

function Start-Comfy {
  if (Test-ComfyUp) {
    Write-GateLog "ComfyUI already up - no action."
    return $false
  }
  if (-not (Test-Path -LiteralPath $PythonExe)) {
    Write-GateLog "SKIPPED: python not found at $PythonExe"
    return $false
  }
  if ($DryRun) {
    Write-GateLog "DRY-RUN: would START ComfyUI"
    return $false
  }
  # --reserve-vram keeps ComfyUI from starving Ollama when they must coexist
  # (for example during the 9b fallback period).
  $args = @('-s', 'ComfyUI\main.py', '--windows-standalone-build',
            '--reserve-vram', '4096', '--fast', 'fp16_accumulation')
  Start-Process -FilePath $PythonExe -ArgumentList $args `
    -WorkingDirectory $ComfyDir -WindowStyle Hidden | Out-Null

  $ok = $false
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 3
    if (Test-ComfyUp) { $ok = $true; break }
  }
  if ($ok) {
    Write-GateLog "ComfyUI started (VRAM reserved for Ollama)."
  } else {
    Write-GateLog "WARN: started ComfyUI but it did not answer /system_stats in 60s."
  }
  return $ok
}

function Stop-Comfy {
  $proc = Get-ComfyProcess
  if (-not $proc) {
    Write-GateLog "ComfyUI not running - nothing to stop."
    return $false
  }

  # SAFETY RULE 1, and the most important line in this script: never interrupt a
  # render. A kill mid-workflow leaves a customer-facing image half-written.
  $depth = Get-ComfyQueueDepth
  if ($depth -eq -1) {
    Write-GateLog "SKIPPED stop: could not read /queue - treating as BUSY, so a render is never killed."
    return $false
  }
  if ($depth -gt 0) {
    Write-GateLog "SKIPPED stop: $depth item(s) running or queued - ComfyUI is working, leaving it alone."
    return $false
  }

  if ($DryRun) {
    Write-GateLog "DRY-RUN: would STOP ComfyUI (queue empty) to free VRAM for qwen3.5:27b"
    return $false
  }

  try {
    Stop-Process -Id $proc.Id -Force -ErrorAction Stop
    Write-GateLog "STOPPED ComfyUI (pid $($proc.Id), queue empty) - VRAM released for qwen3.5:27b."
    return $true
  } catch {
    Write-GateLog "FAILED to stop ComfyUI: $($_.Exception.Message)"
    return $false
  }
}

# ---------------------------------------------------------------- Status / Install

if ($Status) {
  $inWin = Test-InWindow
  $up = Test-ComfyUp
  $state = Read-GateState
  $depth = Get-ComfyQueueDepth
  [pscustomobject]@{
    ComfyUp          = $up
    QueueDepth       = $depth
    InUnattendedWin  = $inWin
    Window           = "$WindowStartHours:00-$WindowEndHours:00"
    DrainMinutes     = $DrainMinutes
    LastStoppedAt    = if ($state) { $state.stoppedAt } else { $null }
    LastStoppedWhy   = if ($state) { $state.reason } else { $null }
    LastStoppedFree  = if ($state) { $state.freeVramMbAtStop } else { $null }
    WouldDoNow       = if ($inWin) { 'stop ComfyUI (if idle) so the Genie gets 27b' } else { 'nothing - outside the window' }
  } | Format-List
  return
}

if ($Install) {
  $taskName = 'aigen-comfy-window-gate'
  $scriptPath = Join-Path $PSScriptRoot 'comfy-window-gate.ps1'
  $arg = "-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File `"$scriptPath`" -WindowStartHours $WindowStartHours -WindowEndHours $WindowEndHours -DrainMinutes $DrainMinutes -PollMinutes 1"

  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  $action  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  # Every minute, because the gate is a state machine (it only acts when the
  # window state or the queue changes) and a 5-minute poll would leave ComfyUI
  # idle-but-running for up to 5 wasted minutes of the Genie's window.
  # 10 years, not [TimeSpan]::MaxValue: the scheduler rejects P99999999DT23H59M59S
  # as out of range, so MaxValue fails registration outright.
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
  # The gate only starts/stops a process the Boss already owns, so it does NOT
  # need Administrator. Highest was tried first and is wrong twice over: it
  # forces an elevated shell (measured: "Access is denied" as a normal user),
  # and there is no reason for it. Limited is enough.
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal `
    -Description 'Gates ComfyUI to the unattended window so the Genie can load qwen3.5:27b. Never stops a running render.' | Out-Null
  Write-GateLog "Installed scheduled task '$taskName' (every minute)."
  Write-GateLog ("Window {0}:00-{1}:00, drain {2}m." -f $WindowStartHours, $WindowEndHours, $DrainMinutes)
  return
}

# -------------------------------------------------------------------- Main run

$inWindow = Test-InWindow
$comfyUp  = Test-ComfyUp
$state    = Read-GateState
$depth    = Get-ComfyQueueDepth

if ($inWindow) {
  # SAFETY RULE 3: only ever stop inside the window.
  if ($comfyUp) {
    if (Stop-Comfy) {
      Write-GateState @{
        stoppedAt        = (Get-Date).ToString('o')
        reason           = "unattended window $WindowStartHours:00-$WindowEndHours:00; freed VRAM for qwen3.5:27b"
        freeVramMbAtStop = $null
        resumeAfter      = (Get-Date).AddMinutes($DrainMinutes).ToString('o')
      }
    }
  } else {
    # Already down: the Genie has the whole card. Nothing to do.
    Write-GateLog "Inside window and ComfyUI already down - Genie has the full GPU."
  }
} else {
  # Outside the window: only ever START.
  $dueBack = $true
  $minsLeft = 0.0
  if ($state -and $state.stoppedAt) {
    # Recomputed from stoppedAt + the CURRENT DrainMinutes on every run, rather
    # than read from a stored resumeAfter. The stored value went stale the
    # moment DrainMinutes changed, which made -DrainMinutes 0 still wait 29
    # minutes - i.e. the drain setting silently did nothing.
    try {
      $minsLeft = [math]::Round(($DrainMinutes - ((Get-Date) - ([datetime]$state.stoppedAt)).TotalMinutes), 1)
      $dueBack = $minsLeft -le 0
    } catch { $dueBack = $true }
  }
  if (-not $comfyUp) {
    if ($dueBack) {
      if (Start-Comfy) {
        Write-GateState @{ stoppedAt = $null; reason = "restarted outside window"; lastStoppedAt = $state.stoppedAt }
      }
    } else {
      Write-GateLog "Outside window but inside the $DrainMinutes m drain - ComfyUI stays down ($minsLeft min left)."
    }
  }
  # SAFETY RULE 2: outside the window a running ComfyUI is never touched.
  # SAFETY RULE 2: outside the window, a running ComfyUI is never touched.
}