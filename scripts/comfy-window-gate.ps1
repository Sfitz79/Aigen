<#
.SYNOPSIS
  Burst-aware GPU gate: gives the Genie qwen3.5:27b without parking ComfyUI all night.

.DESCRIPTION
  WHY, measured 2026-10-04 on this machine:

    ComfyUI resident   ->   243MiB free VRAM -> qwen3.5:27b OOMs on load
    ComfyUI stopped    -> 14538MiB free VRAM -> qwen3.5:27b loads, 4.4 tok/s

  The Genie's reasoning lane is qwen3.5:27b (17GB) and this card has 16GB, so 27b
  cannot load while ComfyUI holds the GPU. The FIRST version of this script held
  ComfyUI down for the entire 00:00-09:00 window. That was correct but blunt: the
  Genie only reasons in short hourly bursts, so the rest of the night the GPU sat
  empty and images could not be generated at 3am.

  BURST-AWARE, so the GPU is shared instead of parked.
  A burst is detected from ground truth, not a timer: Ollama's /api/ps lists the
  models actually resident in VRAM. If qwen3.5:27b is in that list, a big-model
  call is in flight RIGHT NOW and ComfyUI must stay down. When 27b disappears,
  the burst is over and ComfyUI comes back after a short cooldown.

  The cadence is LEARNED, not assumed. The CEO runs hourly, but hardcoding 60
  minutes would be a guess dressed as a fact. The gate measures the gap between
  observed bursts, keeps a rolling median, and uses the LAST observed burst plus
  that interval to predict the next one. A pre-emptive lead keeps ComfyUI down
  slightly BEFORE the predicted burst so 27b can load, rather than colliding
  with an already-running ComfyUI and OOMing.

  SAFETY RAILS, in priority order. A customer-facing render is never sacrificed
  for a reasoning model:

    1. Never stop ComfyUI while a render is running or queued. /queue is checked
       before every stop; an UNREADABLE queue counts as busy, so a flaky HTTP
       call can never cause a kill.
    2. Only STOP inside the unattended window (default 00:00-09:00).
    3. Only START outside it, or when no burst is due inside it.
    4. If the gate stops seeing the bursts it predicted (the model was downgraded,
       the CEO job failed, ComfyUI was wanted for an image), it RELEASES after
       HoldCapMinutes rather than parking the GPU all night on a stale prediction.
       A wrong prediction must not cost the Boss a whole night of images.
    5. Every action is logged with a reason and persisted. Silence is how the
       earlier class of invisible-failure bugs happened.

.PARAMETER Status
  Report what the gate is doing and why, without changing anything.

.PARAMETER DryRun
  Say what would happen, change nothing.

.PARAMETER Install
  Register a Windows scheduled task that calls this script every minute.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\comfy-window-gate.ps1 -Status
.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\comfy-window-gate.ps1 -Install
#>
[CmdletBinding(DefaultParameterSetName = 'Run')]
param(
  [int]$WindowStartHours = 0,
  [int]$WindowEndHours = 9,
  # Grace after the last observed burst before ComfyUI is allowed back.
  [int]$CooldownMinutes = 10,
  # Keep ComfyUI down this long BEFORE a predicted burst so 27b can load.
  [int]$LeadMinutes = 4,
  # Never hold the GPU down longer than this on prediction alone. This is the
  # guard against a stale cadence parking the GPU all night.
  [int]$HoldCapMinutes = 90,
  [string]$OllamaUrl = 'http://127.0.0.1:11434',
  [string]$ComfyUrl = 'http://127.0.0.1:8188',
  [string]$ComfyDir = 'F:\ComfyUI_windows_portable',
  [string]$PythonExe = 'F:\ComfyUI_windows_portable\python_embeded\python.exe',
  [string]$BigModel = 'qwen3.5:27b',
  [string]$StateFile = "$env:LOCALAPPDATA\aigen\comfy-gate.json",
  [switch]$DryRun,
  [switch]$Status,
  [switch]$Install
)

$ErrorActionPreference = 'Stop'

function Write-GateLog([string]$Message) {
  Write-Host ("[comfy-gate {0}] {1}" -f (Get-Date).ToString('HH:mm:ss'), $Message)
}

# ------------------------------------------------------------------ probes

function Get-ComfyProcess {
  Get-Process -Name python -ErrorAction SilentlyContinue |
    Where-Object { $_.Path -and $_.Path -like "$ComfyDir*" } |
    Select-Object -First 1
}

function Test-ComfyUp {
  # LIVENESS, NOT GPU HEALTH.
  #
  # MEASURED 2026-10-21: /system_stats is the wrong liveness probe. Its handler
  # calls comfy.model_management.get_free_memory(d) for the CUDA device, so a
  # dead GPU context turns it into a 500 - a perfectly healthy ComfyUI then
  # looks dead to every caller. That is exactly what happened: the render died
  # with "CUDA error: unknown error" (cudaErrorUnknown) at 16:39, /system_stats
  # 500'd from then on, and this gate - which probed /system_stats - decided
  # ComfyUI was down and tried to start a SECOND instance every minute on a GPU
  # that was already in a bad state.
  #
  # /queue is pure HTTP and never touches the GPU, so it is the honest liveness
  # signal. GPU health is a separate question and gets its own probe.
  try {
    $r = Invoke-WebRequest -Uri "$ComfyUrl/queue" -TimeoutSec 4 -UseBasicParsing
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Test-ComfyGpuOk {
  # Can the GPU actually do work? /system_stats touches the CUDA context, so a
  # 200 here means the context is healthy; a failure means it is not.
  try {
    $r = Invoke-WebRequest -Uri "$ComfyUrl/system_stats" -TimeoutSec 4 -UseBasicParsing
    return ($r.StatusCode -eq 200)
  } catch { return $false }
}

function Get-ComfyQueueDepth {
  # -1 means "unknown", which Stop-Comfy treats as BUSY.
  try {
    $q = Invoke-RestMethod -Uri "$ComfyUrl/queue" -TimeoutSec 5
    return (@($q.queue_running).Count + @($q.queue_pending).Count)
  } catch { return -1 }
}

function Get-ComfyQueueCounts {
  # Running and pending must be told apart. A job sits in "pending" for the
  # moment between submission and the worker picking it up, so "pending with
  # nothing running" is also what a HEALTHY busy ComfyUI looks like for about a
  # second. Anything that decides to act on the queue has to see the difference,
  # or it will kill live renders.
  try {
    $q = Invoke-RestMethod -Uri "$ComfyUrl/queue" -TimeoutSec 5
    $running = @($q.queue_running).Count
    $pending = @($q.queue_pending).Count
    return [pscustomobject]@{ running = $running; pending = $pending; depth = ($running + $pending) }
  } catch {
    return [pscustomobject]@{ running = -1; pending = -1; depth = -1 }
  }
}

# The burst signal: which models are ACTUALLY resident in VRAM right now.
function Get-LoadedModels {
  try {
    $ps = Invoke-RestMethod -Uri "$OllamaUrl/api/ps" -TimeoutSec 5
    return @($ps.models | ForEach-Object { $_.name })
  } catch { return @() }
}

function Test-InWindow {
  $h = (Get-Date).Hour
  if ($WindowStartHours -eq $WindowEndHours) { return $true }
  if ($WindowStartHours -lt $WindowEndHours) {
    return ($h -ge $WindowStartHours -and $h -lt $WindowEndHours)
  }
  return ($h -ge $WindowStartHours -or $h -lt $WindowEndHours)
}

# ------------------------------------------------------------------ state

function Read-GateState {
  if (Test-Path -LiteralPath $StateFile) {
    try { return (Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json) } catch { }
  }
  return [pscustomobject]@{}
}

function Write-GateState($State) {
  $dir = Split-Path -Parent $StateFile
  if (-not (Test-Path -LiteralPath $dir)) {
    New-Item -ItemType Directory -Path $dir -Force | Out-Null
  }
  $State | ConvertTo-Json -Depth 5 | Set-Content -LiteralPath $StateFile -Encoding UTF8
}

# Rolling median of observed burst-to-burst gaps. Median, not mean, so one long
# gap (a missed night, a model change) cannot stretch the prediction forever.
function Get-LearnedIntervalMinutes($Gaps) {
  $clean = @($Gaps | Where-Object { $_ -gt 0 } | ForEach-Object { [double]$_ })
  if ($clean.Count -eq 0) { return 0 }   # 0 = never observed a cadence yet
  $sorted = $clean | Sort-Object
  return [math]::Round($sorted[[int][math]::Floor($sorted.Count / 2)], 1)
}

# ------------------------------------------------------------------ decisions

# Returns a decision string plus a human reason. Split out so -Status can show
# exactly what the gate would do, using the same code path that runs it.
function Get-BurstDecision($State, $Loaded, [bool]$ComfyUp, [bool]$InWindow) {
  $now = Get-Date
  $burstActive = $Loaded -contains $BigModel
  $lastSeen = $null
  if ($State -and $State.lastBurstAt) {
    try { $lastSeen = [datetime]$State.lastBurstAt } catch { $lastSeen = $null }
  }
  $heldSince = $null
  if ($State -and $State.heldSince) {
    try { $heldSince = [datetime]$State.heldSince } catch { $heldSince = $null }
  }
  $heldFor = if ($heldSince) { ($now - $heldSince).TotalMinutes } else { 0 }

  # SAFETY RAIL 4: a prediction that never arrives must not park the GPU all
  # night. Past the cap we release regardless of what we expected.
  $overCap = ($heldFor -gt $HoldCapMinutes)

  # A burst in flight always wins: ComfyUI must be down RIGHT NOW.
  if ($burstActive) {
    if ($ComfyUp) {
      return [pscustomobject]@{
        Want = 'stop'; Burst = $true
        Reason = "$BigModel is resident in VRAM - a reasoning burst is in progress."
      }
    }
    return [pscustomobject]@{
      Want = 'hold'; Burst = $true
      Reason = "$BigModel is resident - holding ComfyUI down for the burst."
    }
  }

  # Cooldown after the last observed burst.
  if ($lastSeen -and (($now - $lastSeen).TotalMinutes -lt $CooldownMinutes)) {
    $left = [math]::Round($CooldownMinutes - ($now - $lastSeen).TotalMinutes, 1)
    if ($ComfyUp) {
      return [pscustomobject]@{
        Want = 'stop'; Burst = $false
        Reason = "inside the $CooldownMinutes m cooldown after the last burst ($left m left)."
      }
    }
    return [pscustomobject]@{
      Want = 'hold'; Burst = $false
      Reason = "cooldown after last burst, $left m left."
    }
  }

  # No burst now. Pre-emptively free the GPU for the NEXT predicted burst, if we
  # have actually learned a cadence.
  $interval = Get-LearnedIntervalMinutes $State.intervals
  if ($InWindow -and $lastSeen -and $interval -gt 0 -and -not $overCap) {
    $nextExpected = $lastSeen.AddMinutes($interval)
    $holdFrom = $nextExpected.AddMinutes(-1 * $LeadMinutes)
    if ($now -ge $holdFrom) {
      $wait = [math]::Round(($nextExpected - $now).TotalMinutes, 1)
      if ($ComfyUp) {
        return [pscustomobject]@{
          Want = 'stop'; Burst = $false
          Reason = "pre-emptive: next burst expected in $wait m (learned cadence ${interval}m), freeing the GPU ${LeadMinutes}m ahead."
        }
      }
      return [pscustomobject]@{
        Want = 'hold'; Burst = $false
        Reason = "waiting for predicted burst in $wait m (learned cadence ${interval}m)."
      }
    }
  }

  if ($ComfyUp) {
    return [pscustomobject]@{
      Want = 'keep'; Burst = $false
      Reason = if ($overCap) { "no burst; held for $([math]::Round($heldFor,0)) m which is past the ${HoldCapMinutes}m cap - releasing." }
               else { 'no burst due - leaving ComfyUI running.' }
    }
  }
  return [pscustomobject]@{
    Want = 'start'; Burst = $false
    Reason = if (-not $InWindow) { 'outside the unattended window - bringing ComfyUI back.' }
             else { 'no burst due and nothing held - bringing ComfyUI back.' }
  }
}

# ------------------------------------------------------------------ actions

function Start-Comfy {
  if (Test-ComfyUp) { return $true }
  # A COMFYUI PROCESS THAT IS ALREADY RUNNING MUST NOT BE DOUBLED.
  #
  # MEASURED 2026-10-21: the gate ran every minute and, because /system_stats
  # was 500-ing, it kept starting a second ComfyUI. The duplicate initialises
  # CUDA on the same card as the live instance and can fault the running one's
  # context - which is how the 11-scene storyboard render died with
  # "CUDA error: unknown error" and the queue wedged with a job that never
  # started. A duplicate that cannot bind 8188 still initialises CUDA on the
  # way to dying, so "it exits immediately" is not a safety property.
  $existing = Get-ComfyProcess
  if ($existing) {
    Write-GateLog "SKIPPED start: ComfyUI pid $($existing.Id) is already running (not answering /queue yet) - not starting a duplicate."
    return $false
  }
  if (-not (Test-Path -LiteralPath $PythonExe)) {
    Write-GateLog "SKIPPED start: python not found at $PythonExe"
    return $false
  }
  if ($DryRun) { Write-GateLog 'DRY-RUN: would START ComfyUI'; return $false }
  # LOG THE RUNTIME, NOT JUST THE BANNER. On 2026-10-21 the 11-scene storyboard
  # died with "CUDA error: unknown error" and the cause was invisible: comfy_out.log
  # was 0 bytes and the traceback only existed in a console nobody was watching.
  # Every start now appends stdout AND stderr to files, so a future fault is
  # diagnosable from the log instead of inferred.
  $outLog = Join-Path $ComfyDir 'comfy_out.log'
  $errLog = Join-Path $ComfyDir 'comfy_err.log'
  $pyArgs = '-s ComfyUI\main.py --windows-standalone-build --reserve-vram 4096 --fast fp16_accumulation'
  # cmd.exe wrapper so the output is APPENDED, not truncated on every restart.
  $cmdLine = "/c `"`"$PythonExe`" $pyArgs >> `"$outLog`" 2>> `"$errLog`"`""
  Start-Process -FilePath 'cmd.exe' -ArgumentList $cmdLine -WorkingDirectory $ComfyDir -WindowStyle Hidden | Out-Null
  for ($i = 0; $i -lt 20; $i++) {
    Start-Sleep -Seconds 3
    if (Test-ComfyUp) { Write-GateLog 'ComfyUI started (VRAM reserved for Ollama).'; return $true }
  }
  Write-GateLog 'WARN: started ComfyUI but it did not answer /queue in 60s.'
  return $false
}

function Stop-Comfy {
  $proc = Get-ComfyProcess
  if (-not $proc) { Write-GateLog 'ComfyUI not running - nothing to stop.'; return $false }

  # SAFETY RAIL 1: never interrupt a render.
  $depth = Get-ComfyQueueDepth
  if ($depth -eq -1) {
    Write-GateLog 'SKIPPED stop: /queue unreadable - treating as BUSY, so a render is never killed.'
    return $false
  }
  if ($depth -gt 0) {
    Write-GateLog "SKIPPED stop: $depth item(s) running or queued - leaving ComfyUI alone."
    return $false
  }
  if ($DryRun) { Write-GateLog 'DRY-RUN: would STOP ComfyUI (queue empty) to free VRAM'; return $false }

  try {
    Stop-Process -Id $proc.Id -Force -ErrorAction Stop
    Write-GateLog "STOPPED ComfyUI (pid $($proc.Id), queue empty) - VRAM released for $BigModel."
    return $true
  } catch {
    Write-GateLog "FAILED to stop ComfyUI: $($_.Exception.Message)"
    return $false
  }
}

function Restart-Comfy {
  # A ComfyUI that is ALIVE but whose GPU context is dead is WORSE than a stopped
  # one: it accepts prompts, queues them, and never finishes them. The 2026-10-21
  # storyboard render sat in the queue for 20+ minutes with the worker thread
  # hung on a dead CUDA context. Only a restart clears it.
  $proc = Get-ComfyProcess
  if (-not $proc) { Write-GateLog 'SKIPPED restart: no ComfyUI process found.'; return $false }
  try {
    Stop-Process -Id $proc.Id -Force -ErrorAction Stop
    Write-GateLog "STOPPED wedged ComfyUI (pid $($proc.Id)) - its GPU context is broken, restarting it."
  } catch {
    Write-GateLog "FAILED to stop wedged ComfyUI: $($_.Exception.Message)"
    return $false
  }
  Start-Sleep -Seconds 5
  return (Start-Comfy)
}

# ------------------------------------------------------------------ Status / Install

if ($Status) {
  $st      = Read-GateState
  $loaded  = Get-LoadedModels
  $up      = Test-ComfyUp
  $gpuOk   = Test-ComfyGpuOk
  $inWin   = Test-InWindow
  $depth   = Get-ComfyQueueDepth
  $dec     = Get-BurstDecision $st $loaded $up $inWin
  $learned = Get-LearnedIntervalMinutes $st.intervals
  [pscustomobject]@{
    ComfyUp         = $up
    ComfyGpuOk      = $gpuOk
    ComfyWedged     = ($up -and -not $gpuOk)
    QueueDepth      = $depth
    LoadedModels    = ($loaded -join ', ')
    BurstActive     = ($loaded -contains $BigModel)
    InUnattendedWin = $inWin
    Window          = "$($WindowStartHours):00-$($WindowEndHours):00"
    LearnedCadence  = if ($learned -gt 0) { "$learned min" } else { 'not learned yet' }
    LastBurstAt     = $st.lastBurstAt
    HeldSince       = $st.heldSince
    LastWedgeRestart = $st.lastWedgeRestartAt
    Decision        = $dec.Want
    Why             = $dec.Reason
  } | Format-List
  return
}

if ($Install) {
  $taskName = 'aigen-comfy-window-gate'
  $scriptPath = Join-Path $PSScriptRoot 'comfy-window-gate.ps1'
  $arg = ('-NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "{0}" ' +
          '-WindowStartHours {1} -WindowEndHours {2} -CooldownMinutes {3} -LeadMinutes {4} -HoldCapMinutes {5} -BigModel {6}') -f `
         $scriptPath, $WindowStartHours, $WindowEndHours, $CooldownMinutes, $LeadMinutes, $HoldCapMinutes, $BigModel

  Unregister-ScheduledTask -TaskName $taskName -Confirm:$false -ErrorAction SilentlyContinue
  $action  = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument $arg
  # Every minute: the gate is a state machine that acts on a changing condition,
  # and a coarse poll would leave ComfyUI down for minutes after a burst ended.
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 1) -RepetitionDuration (New-TimeSpan -Days 3650)
  # Limited, not Highest: the gate only manages a process this user already owns,
  # and Highest would demand an elevated shell (measured: "Access is denied").
  $principal = New-ScheduledTaskPrincipal -UserId $env:USERNAME -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $taskName -Action $action -Trigger $trigger -Principal $principal `
    -Description 'Burst-aware GPU gate: gives the Genie qwen3.5:27b during reasoning bursts without parking ComfyUI all night.' | Out-Null
  Write-GateLog ("Installed '{0}' every minute." -f $taskName)
  Write-GateLog ("Window {0}:00-{1}:00, cooldown {2}m, lead {3}m, hold cap {4}m." -f `
                 $WindowStartHours, $WindowEndHours, $CooldownMinutes, $LeadMinutes, $HoldCapMinutes)
  return
}

# -------------------------------------------------------------------- main

$st      = Read-GateState
$loaded  = Get-LoadedModels
$up      = Test-ComfyUp
$inWin   = Test-InWindow
$burstNow = $loaded -contains $BigModel
$now     = Get-Date

# Learn the cadence from what actually happened, BEFORE acting on a prediction.
$gaps = @($st.intervals)
if ($burstNow -and $st.lastBurstAt) {
  try {
    $gap = [math]::Round((($now - ([datetime]$st.lastBurstAt)).TotalMinutes), 1)
    if ($gap -gt 0) {
      $gaps += $gap
      if ($gaps.Count -gt 8) { $gaps = $gaps[-8..-1] }   # bounded memory
      $learned = Get-LearnedIntervalMinutes $gaps
      Write-GateLog ("burst observed - gap ${gap}m, learned cadence now ${learned}m.")
    }
  } catch { }
}

$dec = Get-BurstDecision $st $loaded $up $inWin

# --------------------------------------------------------------- wedge repair
# A LIVE ComfyUI whose GPU context is dead must be restarted, because it will
# accept prompts and never finish them. The 2026-10-21 11-scene storyboard
# render sat queued for 20+ minutes against a worker thread hung on a dead
# CUDA context - /queue said "1 pending", /system_stats said 500.
#
# RATE LIMITED: if /system_stats fails for a reason that has nothing to do with
# the GPU (a ComfyUI version change, say), an unlimited restart loop would
# thrash the card every minute. One restart per WedgeRestartCooldownMinutes.
$WedgeRestartCooldownMinutes = 15
$WedgePendingGraceMinutes = 5
if ($up -and -not (Test-ComfyGpuOk)) {
  $running = Get-ComfyQueueCounts
  $depth = $running.depth
  $lastWedge = $null
  if ($st.lastWedgeRestartAt) {
    try { $lastWedge = [datetime]$st.lastWedgeRestartAt } catch { $lastWedge = $null }
  }
  $wedgeAge = if ($lastWedge) { ($now - $lastWedge).TotalMinutes } else { 999 }

  # NEVER RESTART WHILE A RENDER IS ACTUALLY RUNNING.
  #
  # /queue shows a job as "pending" for the moment between submission and the
  # worker picking it up, so "pending with nothing running" is ALSO what a
  # healthy, busy ComfyUI looks like for about a second. Restarting on that
  # signal would kill live customer renders. So:
  #   running > 0  -> a render is in flight. Never touch it.
  #   pending > 0  -> could be a fresh submission OR a wedged queue. Only act
  #                   once the condition has persisted for the grace period.
  #   nothing      -> clear wedge. Restart now.
  if ($running.running -gt 0) {
    Write-GateLog "ComfyUI is alive but /system_stats fails, and $($running.running) job(s) are RUNNING - not restarting under a live render."
  } else {
    $firstSeen = $null
    if ($st.wedgePendingSince) {
      try { $firstSeen = [datetime]$st.wedgePendingSince } catch { $firstSeen = $null }
    }
    if ($running.pending -gt 0) {
      if (-not $firstSeen) {
        $firstSeen = $now
        Write-GateState @{ heldSince = $st.heldSince; lastBurstAt = $st.lastBurstAt; intervals = $gaps; reason = $dec.Reason; wedgePendingSince = $now.ToString('o'); lastWedgeRestartAt = $st.lastWedgeRestartAt }
        Write-GateLog "ComfyUI is alive but /system_stats fails with $($running.pending) job(s) pending - watching for $WedgePendingGraceMinutes m before calling it wedged."
      } else {
        $pendingAge = ($now - $firstSeen).TotalMinutes
        if ($pendingAge -lt $WedgePendingGraceMinutes) {
          Write-GateLog "ComfyUI is alive but /system_stats fails with $($running.pending) job(s) pending for ${pendingAge}m - waiting for the $WedgePendingGraceMinutes m grace period."
        } elseif ($wedgeAge -ge $WedgeRestartCooldownMinutes) {
          Write-GateLog "ComfyUI is alive but /system_stats fails and $($running.pending) job(s) have been pending for ${pendingAge}m - they can never complete on a dead GPU context. Restarting and dropping them."
          if (Restart-Comfy) {
            Write-GateState @{
              heldSince       = $st.heldSince
              lastBurstAt     = $st.lastBurstAt
              intervals       = $gaps
              reason          = 'restarted a wedged ComfyUI (GPU context broken, jobs pending)'
              wedgePendingSince = $null
              lastWedgeRestartAt = $now.ToString('o')
            }
          }
        } else {
          Write-GateLog "ComfyUI is alive but /system_stats fails - restarted ${wedgeAge}m ago, cooling down."
        }
      }
    } elseif ($wedgeAge -ge $WedgeRestartCooldownMinutes) {
      Write-GateLog 'ComfyUI is ALIVE but /system_stats fails - its GPU context is broken. Restarting it.'
      if (Restart-Comfy) {
        Write-GateState @{
          heldSince       = $st.heldSince
          lastBurstAt     = $st.lastBurstAt
          intervals       = $gaps
          reason          = 'restarted a wedged ComfyUI (GPU context broken)'
          wedgePendingSince = $null
          lastWedgeRestartAt = $now.ToString('o')
        }
      }
    } else {
      Write-GateLog "ComfyUI is alive but /system_stats fails - restarted ${wedgeAge}m ago, cooling down."
    }
  }
}

switch ($dec.Want) {
  'stop' {
    # SAFETY RAIL 2: only ever stop inside the unattended window.
    if (-not $inWin) {
      Write-GateLog "outside the window - NOT stopping ComfyUI. ($($dec.Reason))"
      break
    }
    if (Stop-Comfy) {
      Write-GateState @{
        heldSince   = $now.ToString('o')
        lastBurstAt = $st.lastBurstAt
        intervals   = $gaps
        reason      = $dec.Reason
      }
    }
  }
  'hold' { }
  'start' { if (Start-Comfy) {
              Write-GateState @{ heldSince = $null; lastBurstAt = $st.lastBurstAt; intervals = $gaps; reason = $dec.Reason }
            } }
  'keep'  { Write-GateLog $dec.Reason }
}