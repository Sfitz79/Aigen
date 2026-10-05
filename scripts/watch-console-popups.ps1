# Watch for processes that open a visible console window, and record WHO started them.
#
# Run detached and hidden:
#   powershell -ExecutionPolicy Bypass -File scripts\watch-console-popups.ps1
# Read / stop:
#   powershell -ExecutionPolicy Bypass -File scripts\watch-console-popups.ps1 -Report
#   powersheet -ExecutionPolicy Bypass -File scripts\watch-console-popups.ps1 -Stop
param([switch]$Report, [switch]$Stop)

$ErrorActionPreference = 'Continue'
$dir = Join-Path $env:TEMP 'pctg'
$log = Join-Path $dir 'popup-watch.log'
New-Item -ItemType Directory -Force -Path $dir | Out-Null

function Log([string]$m) {
  Add-Content -Path (Join-Path $env:TEMP 'pctg\popup-watch.log') `
              -Value ('[{0}] {1}' -f (Get-Date -Format 'HH:mm:ss'), $m)
}

if ($Report) {
  if (Test-Path $log) { Get-Content $log -Tail 150 } else { "no log at $log" }
  return
}
if ($Stop) {
  $needle = 'watch-console' + '-popups.ps1'
  Get-CimInstance Win32_Process -Filter "Name='powershell.exe'" |
    Where-Object { $_.CommandLine -match '-File' -and $_.CommandLine -match $needle } |
    ForEach-Object { Stop-Process -Id $_.ProcessId -Force }
  'watcher stopped'
  return
}

# Console apps that can open a window when launched by a scheduler or a service.
# node.exe and php.exe count: both are console-subsystem binaries.
$CONSOLE = '^(cmd|conhost|powershell|pwsh|WindowsTerminal|node|php|python|ollama|wscript|cscript)\.exe$'

# The -Action block below runs in its own scope, where variables from this script
# are invisible. Publishing the pattern globally is what stops
# 'if ($name -notmatch $CONSOLE) { return }' from silently matching EVERY process
# (a $null pattern makes -notmatch true), which is why v3 recorded nothing.
$global:popupConsolePattern = $CONSOLE

# ---------------------------------------------------------------------------
# Why this file looks the way it does
# ---------------------------------------------------------------------------
# v1 resolved each parent with a LIVE CIM lookup inside the event handler and got
# 'parent=?' for 12 of 14 entries. That is structural, not retryable: a short-lived
# parent (a cmd.exe that spawns conhost.exe and exits) is already gone by the time
# the event is delivered.
#
# v2 kept its own PID table but in a $script: variable, then used $using: for the
# log path inside the -Action block. Both are invalid there. An -Action block runs
# in its OWN scope: $script: resolves to the event subscriber, not this script, and
# $using: only exists inside ForEach-Object/Where-Object. So v2 "ran fine" for ten
# minutes and logged nothing at all.
#
# v3 logs its own failures, keeps the table in $global: so the handler's scope can
# reach it, and uses a ConcurrentDictionary because handler invocations can land on
# different runspace threads where a plain hashtable loses writes.
$global:popupTable = [System.Collections.Concurrent.ConcurrentDictionary[string, object]]::new()

function Get-Entry([string]$id) {
  $v = $null
  if ($global:popupTable.TryGetValue($id, [ref]$v)) { return $v }
  return $null
}

function Describe([string]$id, [int]$depth) {
  $chain = @()
  $seen = @{}
  $cur = $id
  for ($i = 0; $i -lt $depth; $i++) {
    if (-not $cur -or $seen.ContainsKey($cur)) { break }
    $seen[$cur] = $true
    $e = Get-Entry $cur
    if ($e) {
      $cmd = [string]$e.cmd
      if (-not $cmd) { $cmd = $e.name }
      if ($cmd.Length -gt 110) { $cmd = $cmd.Substring(0, 110) + '...' }
      $chain += ('{0}[{1}]' -f $e.name, $cmd)
      $cur = [string]$e.ppid
    } else {
      $live = Get-CimInstance Win32_Process -Filter "ProcessId=$cur"
      if ($live) { $chain += ('{0}[pre-existing]' -f $live.Name); $cur = [string]$live.ParentProcessId }
      else { $chain += "pid=$cur[gone]"; $cur = $null }
    }
  }
  if ($chain.Count -eq 0) { $chain += 'unknown-parent' }
  return ($chain -join ' <- ')
}

$handler = {
  # -----------------------------------------------------------------------
  # ORDER IS THE FIX. Log FIRST, before any shared state, any regex, any CIM
  # call. Then enrich. If the enrichment breaks again, the first line still
  # proves the handler ran and the last successful line localises the fault.
  #
  # Measured history, all on this one watcher:
  #   v1  handler ran; live-CIM parent lookup returned nothing -> 'parent=?'
  #       for 12 of 14 entries, because short-lived parents had already exited.
  #   v2  handler never fired at all. $script: does not resolve inside an
  #       -Action block (it resolves to the SUBSCRIBER's scope) and $using: only
  #       exists inside ForEach-Object/Where-Object. Both threw into a stream
  #       nothing reads in a detached hidden process, so the watcher looked
  #       healthy while recording nothing.
  #   v3  handler fired and logged HANDLER ERROR x4: $script:table was $null for
  #       the same scope reason. Caught, but only because v3 added the catch.
  #   v4  handler fired and went SILENT again after I switched the table to a
  #       ConcurrentDictionary and inlined the regex. Cause not yet isolated;
  #       hence "log on entry, then enrich".
  #
  # Nothing in here may reference Describe, Log, or $CONSOLE. They are all out of
  # scope. The regex is a literal for the same reason.
  # -----------------------------------------------------------------------
  $logFile = Join-Path $env:TEMP 'pctg\popup-watch.log'
  try {
    $e = $Event.SourceEventArgs.NewEvent
    $name = [System.IO.Path]::GetFileName([string]$e.ProcessName)
    $id = [string]$e.ProcessID
    $ppid = [string]$e.ParentProcessID

    # UNCONDITIONAL FIRST WRITE. No filtering, no shared state, no CIM.
    Add-Content -Path $logFile -Value ('[{0}] EVENT name="{1}" pid={2} ppid={3}' -f (Get-Date -Format 'HH:mm:ss.fff'), $name, $id, $ppid)

    # Cache every process, not just console ones: the parent of a console app is
    # frequently not a console app, and that link is the one that names the culprit.
    try { $global:popupTable[$id] = @{ name = $name; cmd = ''; ppid = $ppid } }
    catch { Add-Content -Path $logFile -Value ('[{0}] TABLE WRITE FAILED: {1}' -f (Get-Date -Format 'HH:mm:ss'), $_.Exception.Message) }

    try {
      $p = Get-CimInstance Win32_Process -Filter "ProcessId=$id"
      if ($p -and $p.CommandLine) { $global:popupTable[$id].cmd = [string]$p.CommandLine }
    } catch { }

    # Literal regex, inline - a $null pattern would make -notmatch true for
    # everything and silently return on every single process.
    if ($name -notmatch '^(cmd|conhost|powershell|pwsh|WindowsTerminal|node|php|python|ollama|wscript|cscript)\.exe$') { return }

    # Ancestry walk UP from the parent, through a table that still holds exited
    # processes. A live CIM lookup cannot answer for a dead parent; this can.
    $chain = @()
    $seenIds = @{}
    $cur = $ppid
    for ($i = 0; $i -lt 3; $i++) {
      if (-not $cur -or $seenIds.ContainsKey($cur)) { break }
      $seenIds[$cur] = $true
      $ent = $null
      if ($global:popupTable.TryGetValue($cur, [ref]$ent)) {
        $c = [string]$ent.cmd
        if (-not $c) { $c = $ent.name }
        if ($c.Length -gt 110) { $c = $c.Substring(0, 110) + '...' }
        $chain += ('{0}[{1}]' -f $ent.name, $c)
        $cur = [string]$ent.ppid
      } else {
        $live = Get-CimInstance Win32_Process -Filter "ProcessId=$cur"
        if ($live) { $chain += ('{0}[pre-existing]' -f $live.Name); $cur = [string]$live.ParentProcessId }
        else { $chain += "pid=$cur[gone]"; $cur = $null }
      }
    }
    if ($chain.Count -eq 0) { $chain += 'unknown-parent' }

    Add-Content -Path $logFile -Value ('[{0}] CONSOLE {1} pid={2}  chain: {3}' -f (Get-Date -Format 'HH:mm:ss'), $name, $id, ($chain -join ' <- '))

    if ($global:popupTable.Count -gt 4000) {
      $keep = @($global:popupTable.Keys | Select-Object -Last 2000)
      foreach ($k in @($global:popupTable.Keys)) {
        if ($keep -notcontains $k) { [void]$global:popupTable.TryRemove($k, [ref]$null) }
      }
    }
  } catch {
    Add-Content -Path $logFile -Value ('[{0}] HANDLER ERROR: {1}' -f (Get-Date -Format 'HH:mm:ss'), $_.Exception.Message)
  }
}

# Seed with what is already running so ancestry reaches back past our own start.
$seeded = 0
Get-CimInstance Win32_Process | ForEach-Object {
  $global:popupTable[[string]$_.ProcessId] = @{
    name = [string]$_.Name
    cmd  = [string]$_.CommandLine
    ppid = [string]$_.ParentProcessId
  }
  $seeded++
}

Register-WmiEvent -Class Win32_ProcessStartTrace -SourceIdentifier PCTGPopupWatch -Action $handler | Out-Null

Set-Content -Path $log -Value ''
Log ("watcher started; console pattern {0}" -f $CONSOLE)
Log ('seeded {0} existing processes into the PID table' -f $seeded)
Log 'ancestry resolves from that table 3 levels deep, so an EXITED parent still names itself'

# Never again let "running" be mistaken for "working".
$subs = @(Get-EventSubscriber -SourceIdentifier PCTGPopupWatch -ErrorAction SilentlyContinue)
Log ('subscription registered: {0}' -f ($subs.Count -gt 0))
if ($subs.Count -eq 0) {
  Log 'FATAL: no event subscription - this watcher will record nothing.'
}

# NO Start-Job ANYWHERE.
#
# MEASURED: while this script contained a Start-Job (used to write a delayed
# "SELFTEST" line) plus a Register-ObjectEvent for JobEnded, its WMI -Action block
# NEVER executed - not even an unconditional first write inside the handler -
# while the process stayed alive and the subscription reported registered: True.
# A control handler registered in a different process fired for the same
# process-start events at the same time. So the fault was in this process, not the
# handler body: the extra background runspace disrupted event dispatch in the
# parent runspace. Liveness is now proven by a heartbeat on the main loop instead.
$beats = 0
$events = 0
while ($true) {
  Start-Sleep -Milliseconds 750
  $beats++
  if ($beats % 40 -eq 0) {
    $events = @(Select-String -Path $log -Pattern ' CONSOLE ' -SimpleMatch:$false -ErrorAction SilentlyContinue).Count
    Log ('heartbeat: alive, {0} console events recorded so far' -f $events)
  }
}