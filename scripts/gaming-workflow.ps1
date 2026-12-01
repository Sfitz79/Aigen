[CmdletBinding(DefaultParameterSetName = 'Pause')]
param(
  [Parameter(ParameterSetName = 'Resume')]
  [switch]$Resume,
  [Parameter(ParameterSetName = 'Reschedule')]
  [switch]$Reschedule,
  [Parameter(ParameterSetName = 'Pause')]
  [datetime]$Until,
  [Parameter(ParameterSetName = 'Pause')]
  [switch]$DryRun
)

$ErrorActionPreference = 'Stop'
$RepoRoot = Split-Path -Parent $PSScriptRoot
$ComposeFile = Join-Path $RepoRoot 'deployment\self-hosted\docker-compose.yml'
$StateDir = Join-Path $RepoRoot '.local'
$StateFile = Join-Path $StateDir 'gaming-pause-state.json'
$TaskName = 'Aigen-Gaming-Workflow-Resume'
$DockerDesktop = Join-Path $env:ProgramFiles 'Docker\Docker\Docker Desktop.exe'
$OllamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama.exe'
if (-not (Test-Path $OllamaExe)) { $OllamaExe = Join-Path $env:LOCALAPPDATA 'Programs\Ollama\ollama app.exe' }

function Write-Log([string]$Message) {
  $line = '[{0}] {1}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Message
  Write-Host $line
  if (-not $DryRun) {
    New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
    Add-Content -LiteralPath (Join-Path $StateDir 'service-control.log') -Value $line
  }
}

function Test-OllamaRunning {
  return [bool](Get-NetTCPConnection -State Listen -LocalPort 11434 -ErrorAction SilentlyContinue)
}

function Test-DockerEngine {
  $previousErrorActionPreference = $ErrorActionPreference
  $ErrorActionPreference = 'Continue'
  try {
    & docker info 2>$null | Out-Null
    return ($LASTEXITCODE -eq 0)
  } finally {
    $ErrorActionPreference = $previousErrorActionPreference
  }
}

function Get-RunningComposeServices {
  $output = & docker compose -f $ComposeFile ps --services --filter status=running 2>&1
  if ($LASTEXITCODE -ne 0) { throw "Unable to read running Compose services: $($output -join ' ')" }
  return @($output | ForEach-Object { "$($_)".Trim() } | Where-Object { $_ })
}

function Invoke-Resume {
  if (-not (Test-Path -LiteralPath $StateFile)) {
    Write-Log 'No saved gaming pause state; nothing to resume.'
    Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
    return
  }

  $state = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
  if ($state.composeServices.Count -gt 0) {
    $engineReady = $false
    for ($attempt = 0; $attempt -lt 90; $attempt++) {
      & docker info 2>$null | Out-Null
      if ($LASTEXITCODE -eq 0) { $engineReady = $true; break }
      if ($attempt -eq 0 -and -not (Get-Process 'Docker Desktop' -ErrorAction SilentlyContinue)) {
        if (Test-Path -LiteralPath $DockerDesktop) { Start-Process -FilePath $DockerDesktop -WindowStyle Hidden }
      }
      Start-Sleep -Seconds 2
    }
    if (-not $engineReady) { throw 'Docker engine did not become ready; saved resume state was kept for retry.' }
    & docker compose -f $ComposeFile start @($state.composeServices) 2>&1 | ForEach-Object { Write-Log "Docker: $_" }
    if ($LASTEXITCODE -ne 0) { throw 'One or more previously running Compose services did not start; saved resume state was kept.' }
  }

  if ($state.ollamaWasRunning -and -not (Test-OllamaRunning)) {
    if (-not (Test-Path -LiteralPath $OllamaExe)) { throw "Ollama executable not found at $OllamaExe; saved resume state was kept." }
    $env:OLLAMA_ORIGINS = 'https://aigen.pctechguy.app,http://localhost:3000,http://127.0.0.1:3000,https://studio.pctechguyonline.com'
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
    for ($attempt = 0; $attempt -lt 30 -and -not (Test-OllamaRunning); $attempt++) { Start-Sleep -Seconds 1 }
    if (-not (Test-OllamaRunning)) { throw 'Ollama did not resume on port 11434; saved resume state was kept.' }
  }

  Remove-Item -LiteralPath $StateFile -Force
  Unregister-ScheduledTask -TaskName $TaskName -Confirm:$false -ErrorAction SilentlyContinue
  Write-Log 'Gaming pause resumed: previously running Docker services and Ollama are restored.'
}

if ($Resume) {
  Invoke-Resume
  exit 0
}

if ($Reschedule) {
  if (-not (Test-Path -LiteralPath $StateFile)) { throw 'No saved gaming pause state exists to reschedule.' }
  $savedState = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
  $resumeAt = (Get-Date).Date.AddHours(23)
  if ($resumeAt -le (Get-Date)) { $resumeAt = $resumeAt.AddDays(1) }
  $savedState.resumeAt = $resumeAt.ToString('o')
  $savedState | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $StateFile -Encoding UTF8
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Resume"
  $trigger = New-ScheduledTaskTrigger -Once -At $resumeAt
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Resume only the Docker services and Ollama that were running before gaming mode.' -Force | Out-Null
  Write-Log ("Gaming resume rescheduled for {0} local time." -f $resumeAt.ToString('yyyy-MM-dd HH:mm zzz'))
  exit 0
}

$composeServices = @()
$dockerReachable = $false
$ollamaWasRunning = $false
$resumeAt = if ($PSBoundParameters.ContainsKey('Until')) { $Until } else { (Get-Date).Date.AddHours(23) }
if ($resumeAt -le (Get-Date)) { throw 'The resume time must be in the future.' }
$savedStateExists = Test-Path -LiteralPath $StateFile
if ($savedStateExists) {
  if (Get-ScheduledTask -TaskName $TaskName -ErrorAction SilentlyContinue) {
    throw "A gaming pause is already scheduled. Resume state is at $StateFile."
  }
  $savedState = Get-Content -LiteralPath $StateFile -Raw | ConvertFrom-Json
  if (Test-DockerEngine) {
    $dockerReachable = $true
    $currentlyRunning = @(Get-RunningComposeServices)
    $notRunning = @($savedState.composeServices | Where-Object { $_ -notin $currentlyRunning })
    if ($notRunning.Count -gt 0) {
      throw "Saved gaming pause is partial (some saved services are already stopped: $($notRunning -join ', ')); use -Resume to restore before retrying."
    }
  } elseif (@($savedState.composeServices).Count -gt 0) {
    throw 'Saved gaming pause expected Docker services, but the Docker engine is unavailable; use -Resume to restore before retrying.'
  }
  $composeServices = @($savedState.composeServices)
  $ollamaWasRunning = [bool]$savedState.ollamaWasRunning
  $resumeAt = [datetime]::Parse($savedState.resumeAt).ToLocalTime()
} else {
  if (Test-DockerEngine) {
    $dockerReachable = $true
    $composeServices = @(Get-RunningComposeServices)
  }
  $ollamaWasRunning = Test-OllamaRunning
}
$state = [ordered]@{
  createdAt = if ($savedStateExists) { $savedState.createdAt } else { (Get-Date).ToString('o') }
  resumeAt = $resumeAt.ToString('o')
  dockerWasReachable = $dockerReachable
  composeServices = @($composeServices)
  ollamaWasRunning = $ollamaWasRunning
}

if ($DryRun) {
  Write-Log ("DRY RUN: would pause {0} running Compose service(s), Ollama={1}; resume scheduled for {2}." -f $composeServices.Count, $ollamaWasRunning, $resumeAt.ToString('yyyy-MM-dd HH:mm zzz'))
  exit 0
}

New-Item -ItemType Directory -Force -Path $StateDir | Out-Null
if (-not $savedStateExists) { $state | ConvertTo-Json -Depth 4 | Set-Content -LiteralPath $StateFile -Encoding UTF8 }
try {
  $action = New-ScheduledTaskAction -Execute 'powershell.exe' -Argument "-NoProfile -ExecutionPolicy Bypass -File `"$PSCommandPath`" -Resume"
  $trigger = New-ScheduledTaskTrigger -Once -At $resumeAt
  $settings = New-ScheduledTaskSettingsSet -StartWhenAvailable -WakeToRun -ExecutionTimeLimit (New-TimeSpan -Minutes 10)
  $principal = New-ScheduledTaskPrincipal -UserId "$env:USERDOMAIN\$env:USERNAME" -LogonType Interactive -RunLevel Limited
  Register-ScheduledTask -TaskName $TaskName -Action $action -Trigger $trigger -Settings $settings -Principal $principal -Description 'Resume only the Docker services and Ollama that were running before gaming mode.' -Force | Out-Null
} catch {
  Remove-Item -LiteralPath $StateFile -Force -ErrorAction SilentlyContinue
  throw
}
Write-Log ("Gaming pause recorded; automatic resume scheduled for {0}." -f $resumeAt.ToString('yyyy-MM-dd HH:mm zzz'))

try {
  if ($composeServices.Count -gt 0) {
    & docker compose -f $ComposeFile stop @composeServices 2>&1 | ForEach-Object { Write-Log "Docker: $_" }
    if ($LASTEXITCODE -ne 0) { throw 'Docker Compose did not stop cleanly.' }
  }
  if ($ollamaWasRunning) {
    $ollamaProcesses = @(Get-CimInstance Win32_Process -ErrorAction SilentlyContinue | Where-Object { $_.Name -match '^ollama( app)?\.exe$' })
    foreach ($process in $ollamaProcesses) { Stop-Process -Id $process.ProcessId -ErrorAction Stop }
    if (Test-OllamaRunning) { throw 'Ollama still has a listener on port 11434.' }
  }
  Write-Log 'Gaming mode active: saved Docker services and Ollama are stopped; scheduled resume is armed.'
} catch {
  Write-Log "Pause incomplete: $($_.Exception.Message)"
  throw
}
