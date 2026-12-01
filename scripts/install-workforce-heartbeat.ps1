<#
.SYNOPSIS
  Keeps the aigen workforce ticking without the Boss touching anything.

.DESCRIPTION
  Why this exists, measured 2026-10-01: the workforce was only ever triggered by
  the Boss's browser (TopBar/WorkforcePanel/LogsPanel/SocialPanel all POST
  /api/workforce), so closing the tab stopped all 22 jobs. Then Vercel cron was
  added - but Vercel's own docs are explicit that the Hobby plan runs cron ONCE
  PER DAY and that a sub-daily expression fails deployment. So on Hobby the
  heartbeat has to come from outside Vercel.

  This machine is already on 24/7 hosting ComfyUI, Ollama and Docker, so it is
  the natural heartbeat. Windows Task Scheduler calls /api/cron/workforce on an
  interval; the endpoint is idempotent and self-throttling (runWorkforceTick skips
  any job whose interval has not elapsed), so calling it often is safe and cheap.

  -EverySeconds is deliberately NOT used. Vercel freezes a lambda the moment the
  response returns, so the self-chain in the endpoint is a bonus, not the spine.
  This external caller is the spine, which is why it lives outside Vercel.

.PARAMETER IntervalMinutes
  How often to ping. Default 5. The workforce's own job intervals gate the real
  work, so this only needs to be frequent enough to not miss them.

.PARAMETER Install
  Register the scheduled task (run once, from an elevated PowerShell if you want
  it to survive a user-not-logged-on state).

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\install-workforce-heartbeat.ps1
  powershell -ExecutionPolicy Bypass -File .\scripts\install-workforce-heartbeat.ps1 -Install
#>
[CmdletBinding()]
param(
  [int]$IntervalMinutes = 5,
  [string]$Url = '',
  [switch]$Install,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Continue'

# WHERE THE TICK MUST GO: the LOCAL app, not the public hostname.
#
# MEASURED 2026-12-01. aigen.pctechguy.app resolves to the Vercel deployment
# (x-vercel-id on every response), and that deployment has NO filesystem, NO PHP,
# NO Byparr, NO Ollama and NO ComfyUI. So a tick sent there can never replace a
# supplier feed, run the PcBuilder importer, or refresh retailer prices - it just
# reports success while doing none of the work the Boss asked for.
#
# The local container on :3000 is the only process that has all of those, and it
# is published at the same hostname through the Cloudflare tunnel. Ticking it
# directly removes the hop and the class of "green heartbeat, no work" failures.
# Override with AIGEN_WORKFORCE_URL or -Url when the app moves.
if (-not $Url) { $Url = $env:AIGEN_WORKFORCE_URL }
if (-not $Url) { $Url = 'http://127.0.0.1:3000/api/cron/workforce' }
$TaskName = 'PCTG aigen workforce heartbeat'
$LogDir = Join-Path $env:APPDATA 'pctg\heartbeat'
$LogFile = Join-Path $LogDir 'heartbeat.log'

function Write-HeartbeatLog([string]$msg) {
  try {
    if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }
    Add-Content -Path $LogFile -Value "$(Get-Date -Format 'yyyy-MM-dd HH:mm:ss')  $msg"
    # Keep the log from growing without bound.
    if ((Get-Item $LogFile).Length -gt 2MB) {
      Get-Content $LogFile -Tail 500 | Set-Content $LogFile
    }
  } catch { }
}

# ---------------------------------------------------------------- one ping
function Get-CronSecret {
  # Order matters: explicit environment first, then the repo's .env.local, which is
  # the same file the Docker container reads (env_file: ../../.env.local). Reading
  # both means the three places that must agree - container, Vercel, this task -
  # start from one file instead of three hand-maintained copies.
  #
  # WHY THE .env.local FALLBACK EXISTS. Measured 2026-10-07: this task logged
  # "SKIPPED - CRON_SECRET is not set" every 5 minutes and exited 0, so Task
  # Scheduler reported the heartbeat as succeeding while the workforce was never
  # pinged. A skip that reports success is worse than a failure, because nothing
  # ever goes red. The secret was in .env.local the whole time; only the User and
  # Machine environments were empty.
  $v = [Environment]::GetEnvironmentVariable('CRON_SECRET', 'User')
  if ($v) { return $v.Trim() }
  $v = [Environment]::GetEnvironmentVariable('CRON_SECRET', 'Machine')
  if ($v) { return $v.Trim() }

  $envFile = Join-Path $PSScriptRoot '..\.env.local'
  if (Test-Path $envFile) {
    $line = Get-Content $envFile -ErrorAction SilentlyContinue |
      Where-Object { $_ -match '^\s*CRON_SECRET\s*=' } | Select-Object -First 1
    if ($line) {
      $val = ($line -replace '^\s*CRON_SECRET\s*=\s*', '').Trim().Trim('"').Trim("'")
      if ($val) { return $val }
    }
  }
  return $null
}

function Invoke-Heartbeat {
  # CRON_SECRET is read from the machine/user environment, never hard-coded, so
  # rotating the secret on Vercel and here stays a one-place change.
  $secret = Get-CronSecret
  if (-not $secret) {
    # FAIL LOUDLY. Exit 1, not 0: a heartbeat that cannot authenticate is a
    # broken heartbeat, and Task Scheduler must be allowed to see that.
    Write-HeartbeatLog 'FAIL - CRON_SECRET is not set in User, Machine, or .env.local.'
    exit 1
  }
  try {
    $r = Invoke-WebRequest -Uri $Url -Headers @{ Authorization = "Bearer $secret" } -TimeoutSec 280 -UseBasicParsing
    $j = $r.Content | ConvertFrom-Json
    Write-HeartbeatLog ("ok=$($j.ok) url=$Url via=$($j.triggeredBy) busy=$($j.busy) lastTick=$($j.lastTickAt) chain=$($j.chain.next) $($j.error)")
  } catch {
    # A failed ping is logged, never silently swallowed: a heartbeat that has
    # quietly died is exactly the failure this whole mechanism exists to prevent.
    $code = ''
    try { $code = [int]$_.Exception.Response.StatusCode } catch { }
    Write-HeartbeatLog "FAIL url=$Url http=$code $($_.Exception.Message)"
  }
}

# ---------------------------------------------------------------- install
if ($Uninstall) {
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Host "Removed scheduled task '$TaskName'."
  exit 0
}

if ($Install) {
  # Reads CRON_SECRET from the environment at run time, never bakes it into the
  # task definition - a scheduled task's arguments are visible to any local user.
  $payload = Join-Path $LogDir 'heartbeat.ps1'
  if (-not (Test-Path $LogDir)) { New-Item -ItemType Directory -Force -Path $LogDir | Out-Null }
  $self = $MyInvocation.MyCommand.Path
  Set-Content -Path $payload -Value "& '$self'" -Encoding UTF8

  # WINDOWLESS, AND THIS IS THE ACTUAL FIX FOR THE POP-UPS.
  #
  # Measured 2026-10-07: this task fired every 5 minutes and was the only one of
  # the five PCTG/Genie scheduled tasks WITHOUT -WindowStyle Hidden, so every run
  # flashed a real console window on the Boss's desktop. The Boss reported flashes
  # "every 10-30 seconds" - that is this task plus aigen-comfy-window-gate, which
  # runs every 60 seconds. Two independent offenders, one shared cause: a console
  # host allocated per run.
  #
  # Run the task through wscript.exe with a .vbs shim (window style 0). This is
  # deliberately NOT just adding -WindowStyle Hidden: that still allocates a
  # console first and hides it afterwards, which is exactly what produces a brief
  # flash. wscript never creates one, so the window cannot appear at all.
  $shim = Join-Path $LogDir 'heartbeat-hidden.vbs'
  $vbs = @"
' Runs the workforce heartbeat with NO console window.
' WScript.Shell.Run command, window style: 0 = hidden, 1 = normal, 2 = minimised.
' Style 0 (hide) is required; the Boss sees a flash on every run otherwise.
CreateObject("WScript.Shell").Run "powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""$payload""", 0, False
"@
  Set-Content -Path $shim -Value $vbs -Encoding ASCII

  $action = New-ScheduledTaskAction -Execute 'wscript.exe' -Argument "//Nologo `"$shim`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10) `
    -Hidden

  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings `
    -Description "Pings aigen.pctechguy.app/api/cron/workforce so the workforce runs 24/7 without browser interaction. Vercel Hobby cron is daily-only, so this external heartbeat is the real spine." | Out-Null

  Write-Host "Installed scheduled task '$TaskName' every $IntervalMinutes minute(s)."
  Write-Host "  Script  : $self"
  Write-Host "  Log     : $LogFile"
  if (-not [Environment]::GetEnvironmentVariable('CRON_SECRET', 'User') -and -not [Environment]::GetEnvironmentVariable('CRON_SECRET', 'Machine')) {
    Write-Warning "CRON_SECRET is not set yet - the heartbeat will log SKIPPED until it is. Set it in Vercel AND in this machine's User environment, then redeploy."
  }
  Write-Host ''
  Write-Host 'Verify it runs:'
  Write-Host "  Start-ScheduledTask -TaskName '$TaskName'"
  Write-Host "  Get-Content '$LogFile' -Tail 5"
  exit 0
}

# Default: run one ping now, so this file is useful without installing.
Invoke-Heartbeat