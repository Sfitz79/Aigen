# Minimal probe: does Win32_ProcessStartTrace fire at all here, and what shape
# does the event actually have? No filtering, no shared state, log to its own file.
$out = Join-Path $env:TEMP 'pctg\trace-probe.log'
Set-Content -Path $out -Value ("probe start " + (Get-Date -Format 'HH:mm:ss'))

$h = {
  try {
    $e = $Event.SourceEventArgs.NewEvent
    $n = $e.ProcessName
    $i = $e.ProcessID
    $p = $e.ParentProcessID
    $t = $e.__CLASS
    Add-Content -Path (Join-Path $env:TEMP 'pctg\trace-probe.log') `
                -Value ('[{0}] EVENT class={1} name="{2}" pid={3} ppid={4}' -f (Get-Date -Format 'HH:mm:ss.fff'), $t, $n, $i, $p)
  } catch {
    Add-Content -Path (Join-Path $env:TEMP 'pctg\trace-probe.log') `
                -Value ('[{0}] PROBE ERROR {1}' -f (Get-Date -Format 'HH:mm:ss.fff'), $_.Exception.Message)
  }
}

$sub = Register-WmiEvent -Class Win32_ProcessStartTrace -SourceIdentifier ProbeTrace -Action $h
Add-Content -Path $out -Value ('registered: ' + ($null -ne $sub))

$end = (Get-Date).AddSeconds(40)
while ((Get-Date) -lt $end) {
  Start-Sleep -Milliseconds 400
  # prove events are queued even if the action is not firing
  $ev = Get-Event -SourceIdentifier ProbeTrace -ErrorAction SilentlyContinue
  if ($ev) {
    Add-Content -Path $out -Value ('[{0}] QUEUED {1} events' -f (Get-Date -Format 'HH:mm:ss'), @($ev).Count)
    $ev | ForEach-Object { Remove-Event -EventIdentifier $_.EventIdentifier }
  }
}
Add-Content -Path $out -Value 'probe end'