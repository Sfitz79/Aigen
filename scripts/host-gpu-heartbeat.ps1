<#
.SYNOPSIS
  Publishes the HOST's real NVIDIA GPU telemetry to a file the aigen container can read.

.DESCRIPTION
  WHY THIS EXISTS - MEASURED 2026-10-08, not inferred.

  The Autopilot Workforce panel reported "No nvidia-smi detected" and a GPU tile of
  "-". That reads as "this machine has no NVIDIA GPU". It is FALSE. Measured on the
  host in the same session:

      Get-Command nvidia-smi      -> C:\WINDOWS\system32\nvidia-smi.exe
      Win32_VideoController        -> NVIDIA GeForce RTX 5060 Ti
      nvidia-smi --query-gpu=...  -> 4, 8503, 16311, 44   (util%, memUsed, memTotal, tempC)
      driver                      -> 617.42

  The panel was not wrong about ITS OWN runtime, it was wrong to generalise. Measured
  inside the container:

      docker exec aigen_app which nvidia-smi        -> (nothing)
      docker exec aigen_app ls /dev/nvidia*         -> No such file or directory
      nvidia-ctk on the host                       -> not installed

  So the app runs in a Linux container that has no NVIDIA binary and no /dev/nvidia*
  device nodes, while the GPU sits on the Windows host. src/lib/systemProbe.js probes
  the machine it is RUNNING ON, so probeGpu() correctly returned null - and the UI then
  said the flatly untrue thing "No nvidia-smi detected" instead of the true thing
  "this container cannot see the GPU".

  TWO DEFECTS, only one of which the Boss reported:
    D1  the real GPU telemetry was unavailable, so the governor, the model router's
        free-VRAM floor and the panel were all blind on hardware that exists;
    D2  the label stated a machine-level fact ("no nvidia-smi") about a runtime-level
        limitation, which is how a real capability reads as an absent one.

  WHAT GPU PASSTHROUGH WAS RULED OUT. `--gpus all` was considered first and is the
  textbook answer, but it needs the NVIDIA Container Toolkit, and nvidia-ctk is not
  installed on this machine (the only WSL distro is docker-desktop, so there is nowhere
  to install it without restructuring the host). Installing a driver toolchain to read
  three numbers is the wrong trade, and it is an owner-privilege change.

  SO THIS SCRIPT IS THE BRIDGE. A tiny host-side poller runs real nvidia-smi, writes
  the result to a JSON file, and the container reads that file. The numbers are still
  measured from the real driver - nothing is estimated, defaulted or invented.

  WHY A FILE AND NOT A HOST HTTP ENDPOINT. The container already reaches the host over
  host.docker.internal (Ollama and ComfyUI both work that way), so an HTTP listener
  would also work. A file was chosen because it has no listening socket, no port to
  collide, no second always-on process to supervise, and it cannot be reached from
  anything but this container. The container gets it read-only.

  HONESTY RULES BUILT IN (these are the ones that matter):
    - `at` is the epoch-ms the sample was TAKEN on the host. Consumers compute an age
      from it. A sample is never presented as live once it is old - see MAX_SAMPLE_AGE.
    - `ok:false` with a `reason` when nvidia-smi is missing or fails. A bridge that
      cannot see the GPU says so; it never writes zeros.
    - Writes go through a temp file and are then moved into place, so the container can
      never read a half-written JSON document and cache a parse error.

.PARAMETER IntervalSeconds
  Poll period for -Loop. Default 5.

.PARAMETER MaxAgeSeconds
  A sample older than this is treated as UNKNOWN by the consumer, not as live data.

.PARAMETER Install
  Register the hidden scheduled task that keeps the loop alive.

.PARAMETER Uninstall
  Remove the scheduled task and stop the loop.

.EXAMPLE
  # Write one sample now and print it - useful with no install at all.
  powershell -ExecutionPolicy Bypass -File .\scripts\host-gpu-heartbeat.ps1

.EXAMPLE
  # Keep it running forever, every 5s.
  powershell -ExecutionPolicy Bypass -File .\scripts\host-gpu-heartbeat.ps1 -Loop

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\host-gpu-heartbeat.ps1 -Install
#>
[CmdletBinding()]
param(
  [int]$IntervalSeconds = 5,
  [int]$MaxAgeSeconds = 30,
  [switch]$Loop,
  [switch]$Install,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Continue'

# Host path. The project root is one level up from scripts/. Kept as a path the
# compose file can bind-mount, deliberately OUTSIDE the aigen_local named volume -
# a named volume lives inside Docker's own storage on Linux and is NOT the repo's
# .local directory, so the host could not write into it.
$RepoRoot = Split-Path -Parent $PSScriptRoot
$BridgeDir = Join-Path $RepoRoot '.local\host-bridge'
$OutFile = Join-Path $BridgeDir 'gpu.json'
$LogFile = Join-Path $BridgeDir 'heartbeat.log'
$TaskName = 'PCTG aigen host GPU heartbeat'

# Consumed by src/lib/systemProbe.js (HOST_GPU_MAX_AGE_MS). Kept here as the single
# place the number is decided, and mirrored into the file so the consumer can log the
# limit it applied instead of hiding it.
function Write-BridgeLog([string]$msg) {
  try {
    if (-not (Test-Path $BridgeDir)) { New-Item -ItemType Directory -Force -Path $BridgeDir | Out-Null }
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg"
    if ((Get-Item $LogFile).Length -gt 512KB) { Get-Content $LogFile -Tail 200 | Set-Content $LogFile }
  } catch { }
}

/**
 * THE SINGLE-INSTANCE MUTEX. This is the fix for a real fault.
 *
 * MEASURED 2026-10-08/09: the heartbeat log held 2,534 lines and EVERY ONE was a
 * failure -
 *
 *   FAIL writing sample: The process cannot access the file
 *   '...gpu.json.tmp' because it is being used by another process.
 *
 * running from 20:23:48 to 22:57:44. The GPU numbers themselves never failed; the
 * PUBLISH did.
 *
 * Cause, and it is a design fault rather than bad luck. The scheduled task fires every
 * 5 minutes and each firing runs the VBS shim, which launches a brand-new
 * `powershell -File loop.ps1`. Nothing ever stopped the previous one, so loops
 * accumulated, and every one of them wrote to the SAME fixed temp path. Each writer
 * opened gpu.json.tmp, so every other writer lost the race - and a lost race was
 * logged as a failure rather than quietly retried. The task setting
 * `-MultipleInstances IgnoreNew` stops the TASK running twice at once; it does nothing
 * about the orphaned children it leaves behind, which is the actual problem.
 *
 * So there are now three defences, because one was demonstrably not enough:
 *   1. this named mutex - a second loop exits immediately instead of racing;
 *   2. a PER-PROCESS temp filename, so two writers can never collide on a path;
 *   3. a short retry, so a transient lock is not recorded as a failure.
 */
$LoopMutexName = 'Local\PCTG_HostGpuHeartbeat_Loop'

function Get-LoopMutex {
    $m = New-Object System.Threading.Mutex($false, $LoopMutexName)
    $acquired = $false
    try { $acquired = $m.WaitOne(0) } catch [System.Threading.AbandonedMutexException] { $acquired = $true }
    return @{ Mutex = $m; Acquired = $acquired }
}

function Write-GpuSample {
  $sample = [ordered]@{
    at          = [DateTimeOffset]::UtcNow.ToUnixTimeMilliseconds()
    maxAgeSec   = $MaxAgeSeconds
    ok          = $false
    reason      = $null
    source      = 'host-nvidia-smi'
    gpu         = $null
    # Kept beside the data so a consumer that reads only this file can still tell a
    # fresh sample from a dead bridge.
    hostName    = $env:COMPUTERNAME
  }

  $smi = Get-Command nvidia-smi -ErrorAction SilentlyContinue
  if (-not $smi) {
    # TRUE for a laptop with no NVIDIA card or a VM. Say so precisely - the old
    # wording implied the machine had no GPU when the truth was that this
    # PROCESS could not see one.
    $sample.reason = 'nvidia-smi is not present on this host, so no NVIDIA GPU could be queried from here'
    Save-Sample $sample
    return $sample
  }

  try {
    # mem.free is requested as well as mem.total because modelRouter.js sizes the
    # LLM VRAM floor from FREE memory, not total.
    $raw = & nvidia-smi --query-gpu=name,driver_version,utilization.gpu,memory.used,memory.total,memory.free,temperature.gpu --format=csv,noheader,nounits 2>$null
    $line = $raw | Where-Object { $_ -and $_.Trim() } | Select-Object -First 1
    if (-not $line) {
      $sample.reason = 'nvidia-smi ran but returned no GPU rows (driver present, no device attached)'
      Save-Sample $sample
      return $sample
    }

    $p = $line -split ',' | ForEach-Object { $_.Trim() }
    $sample.ok   = $true
    $sample.gpu  = [ordered]@{
      name          = $p[0]
      driverVersion = $p[1]
      utilPct       = [double]$p[2]
      memUsedMB     = [double]$p[3]
      memTotalMB    = [double]$p[4]
      memFreeMB     = [double]$p[5]
      tempC         = [double]$p[6]
    }
    Save-Sample $sample
    return $sample
  } catch {
    $sample.reason = "nvidia-smi failed: $($_.Exception.Message)"
    Save-Sample $sample
    return $sample
  }
}

# Atomic publish. Without this, a container read landing mid-write sees truncated
# JSON, fails to parse, and - if the parse failure is swallowed - keeps serving the
# previous sample while the operator is told nothing.
function Save-Sample($sample) {
    # A PER-PROCESS temp path. Two writers can no longer collide, which is what caused
    # all 2,534 logged failures. $PID keeps it unique within a machine.
    $tmp = "$OutFile.$PID.tmp"
    try {
        if (-not (Test-Path $BridgeDir)) { New-Item -ItemType Directory -Force -Path $BridgeDir | Out-Null }
        $json = $sample | ConvertTo-Json -Depth 5 -Compress

        # NO BOM. Measured 2026-10-08: Windows PowerShell 5.1's `Set-Content -Encoding
        # UTF8` writes EF BB BF ahead of the JSON. The file is then un-parseable by
        # JSON.parse in the container, the probe logs "not valid JSON", falls through to
        # "no GPU" - and the panel shows the original wrong message again with a second
        # plausible cause in the log. An explicit no-BOM UTF8 encoder removes the whole
        # class.
        $utf8NoBom = New-Object System.Text.UTF8Encoding($false)

        # Three attempts. A transient lock from an indexer, a backup job or a scanner
        # is not a bridge failure, and recording it as one is how this log filled with
        # 2,534 lines that all said FAIL while the GPU itself was perfectly healthy.
        $written = $false
        for ($i = 1; $i -le 3 -and -not $written; $i++) {
            try {
                [System.IO.File]::WriteAllText($tmp, $json, $utf8NoBom)
                $written = $true
            } catch {
                if ($i -eq 3) { throw }
                Start-Sleep -Milliseconds (120 * $i)
            }
        }

        Move-Item -LiteralPath $tmp -Destination $OutFile -Force
    } catch {
        Write-BridgeLog "FAIL writing sample: $($_.Exception.Message)"
        try { Remove-Item -LiteralPath $tmp -Force -ErrorAction SilentlyContinue } catch { }
    }
}

# ----------------------------------------------------------------- task control
function Stop-Loop {
    Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" -ErrorAction SilentlyContinue |
    Where-Object { $_.CommandLine -like '*host-gpu-heartbeat*' -and $_.CommandLine -like '*-Loop*' } |
    ForEach-Object {
      try { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; Write-Host "stopped loop pid $($_.ProcessId)" } catch { }
    }
}

# Orphaned writers are the fault being fixed, so -Install cleans them up rather than
# adding yet another one. Without this, reinstalling made the pile-up worse.
if ($Install) {
  Stop-Loop
  Start-Sleep -Seconds 2
}

if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Stop-Loop
  Write-Host "Removed '$TaskName' and stopped any loop."
  exit 0
}

if ($Install) {
  if (-not (Test-Path $BridgeDir)) { New-Item -ItemType Directory -Force -Path $BridgeDir | Out-Null }

  # Written into the task's own folder, not the repo, so an edit to this repo file
  # cannot silently change what an already-installed task runs.
  $payload = Join-Path $BridgeDir 'loop.ps1'
  $self = $MyInvocation.MyCommand.Path
  Set-Content -Path $payload -Value "& '$self' -Loop -IntervalSeconds $IntervalSeconds -MaxAgeSeconds $MaxAgeSeconds" -Encoding UTF8

  # Wscript + window style 0, the same fix as install-workforce-heartbeat.ps1.
  # -WindowStyle Hidden STILL allocates a console and hides it afterwards, which is
  # what flashes a window on the Boss's desktop. wscript never creates one.
  $shim = Join-Path $BridgeDir 'loop-hidden.vbs'
  $vbs = @"
' Runs the aigen host GPU heartbeat with NO console window (style 0).
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""$payload""", 0, False
"@
  Set-Content -Path $shim -Value $vbs -Encoding ASCII

  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "//Nologo `"$shim`""
  # Every 5 minutes: this task only exists to RESTART the loop if the machine rebooted
  # or the loop died. The 5-second cadence belongs to the loop itself, because Task
  # Scheduler's shortest repetition is 1 minute and a GPU sample a minute old is not
  # a live sample.
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes 5)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 1) -Hidden

  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Description "Keeps the aigen host GPU heartbeat loop alive so the Autopilot Workforce panel and the LLM VRAM floor can read the real RTX GPU instead of reporting no GPU." | Out-Null

  Start-ScheduledTask -TaskName $TaskName
  Start-Sleep -Seconds 7
  $s = Write-GpuSample
  Write-Host "Installed '$TaskName' (restarts the loop every 5m)."
  Write-Host "  Bridge file : $OutFile"
  Write-Host "  Container    : /app/.host-bridge/gpu.json (read-only bind mount)"
  Write-Host "  Log          : $LogFile"
  Write-Host "  Sample now   : ok=$($s.ok) gpu=$($s.gpu.name) util=$($s.gpu.utilPct)% mem=$($s.gpu.memUsedMB)/$($s.gpu.memTotalMB)MB temp=$($s.gpu.tempC)C $($s.reason)"
  exit 0
}

if ($Loop) {
    # SINGLE INSTANCE, ENFORCED. Without this the scheduled task's 5-minute "ensure it
    # is alive" restart adds a new loop every time and orphans the previous one; those
    # writers then collide on the publish path, which is exactly what produced 2,534
    # consecutive FAIL lines. See Get-LoopMutex above.
    $lock = Get-LoopMutex
    if (-not $lock.Acquired) {
        Write-BridgeLog 'Another GPU heartbeat loop already holds the mutex; this one exits without writing.'
        exit 0
    }

    # The steady state. Never exits on a bad sample: a single nvidia-smi hiccup must not
    # take the bridge down, because a dead bridge is indistinguishable from no GPU.
    try {
        while ($true) {
            $s = Write-GpuSample
            if (-not $s.ok) { Write-BridgeLog "WARN sample not ok: $($s.reason)" }
            Start-Sleep -Seconds ([math]::Max(1, $IntervalSeconds))
        }
    } finally {
        # Release on any exit so the next scheduled restart can take the lock.
        try { $lock.Mutex.ReleaseMutex() } catch { }
        $lock.Mutex.Dispose()
    }
}

# Default: one sample, printed, so the file is useful with no install at all.
$s = Write-GpuSample
$s | ConvertTo-Json -Depth 5
Write-Host "written: $OutFile"
