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
  [switch]$Install,
  [switch]$Uninstall
)

$ErrorActionPreference = 'Continue'
$Url = 'https://aigen.pctechguy.app/api/cron/workforce'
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
function Invoke-Heartbeat {
  # CRON_SECRET is read from the machine/user environment, never hard-coded, so
  # rotating the secret on Vercel and here stays a one-place change.
  $secret = [Environment]::GetEnvironmentVariable('CRON_SECRET', 'User')
  if (-not $secret) { $secret = [Environment]::GetEnvironmentVariable('CRON_SECRET', 'Machine') }
  if (-not $secret) {
    Write-HeartbeatLog 'SKIPPED - CRON_SECRET is not set in the User or Machine environment.'
    exit 0
  }
  try {
    $r = Invoke-WebRequest -Uri $Url -Headers @{ Authorization = "Bearer $secret" } -TimeoutSec 280 -UseBasicParsing
    $j = $r.Content | ConvertFrom-Json
    Write-HeartbeatLog ("ok=$($j.ok) via=$($j.triggeredBy) busy=$($j.busy) lastTick=$($j.lastTickAt) chain=$($j.chain.next) $($j.error)")
  } catch {
    # A failed ping is logged, never silently swallowed: a heartbeat that has
    # quietly died is exactly the failure this whole mechanism exists to prevent.
    $code = ''
    try { $code = [int]$_.Exception.Response.StatusCode } catch { }
    Write-HeartbeatLog "FAIL http=$code $($_.Exception.Message)"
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

  $action = New-ScheduledTaskAction -Execute 'powershell.exe' `
    -Argument "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File `"$payload`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date).AddMinutes(1) `
    -RepetitionInterval (New-TimeSpan -Minutes $IntervalMinutes)
  $settings = New-ScheduledTaskSettingsSet -AllowStartIfOnBatteries -DontStopIfGoingOnBatteries `
    -StartWhenAvailable -MultipleInstances IgnoreNew -ExecutionTimeLimit (New-TimeSpan -Minutes 10)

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