# watch-studio-dns.ps1
# Polls studio.pctechguyonline.com until the CNAME resolves, then verifies the
# Cloudflare edge serves a response, and finally writes a .flag file that the
# Boss/FGenie can react to. Run detached:
#   powershell -NoProfile -ExecutionPolicy Bypass -File scripts\watch-studio-dns.ps1
$ErrorActionPreference = 'Stop'
$flag = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\.local\studio-dns-ready.flag'
$log  = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen\.local\studio-dns-watch.log'
New-Item -ItemType Directory -Force -Path (Split-Path $log) | Out-Null

function Log([string]$m) {
  $line = "[{0}] {1}" -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $m
  Add-Content -Path $log -Value $line
}

Log 'WATCH STARTED - polling studio.pctechguyonline.com'
for ($i = 1; $i -le 120; $i++) {
  Start-Sleep -Seconds 30
  $found = $false
  try {
    $r = Resolve-DnsName studio.pctechguyonline.com -Type CNAME -ErrorAction Stop
    if ($r -and @($r).Count -gt 0 -and @($r)[0].NameHost) { $found = $true }
  } catch { $found = $false }
  if (-not $found) { Log "poll $i - not resolved yet"; continue }

  Log "poll $i - DNS RESOLVED: $(@($r)[0].NameHost)"
  # Give the edge a moment, then probe HTTPS.
  $edge = $false
  for ($e = 0; $e -lt 10; $e++) {
    try {
      $resp = Invoke-WebRequest -Uri 'https://studio.pctechguyonline.com' -UseBasicParsing -TimeoutSec 20 -MaximumRedirection 0 -ErrorAction Stop
      $edge = $true
      Log "edge probe - HTTP $($resp.StatusCode)"
      break
    } catch {
      if ($_.Exception.Response) {
        $code = [int]$_.Exception.Response.StatusCode
        Log "edge probe - HTTP $code (edge up, tunnel serving)"
        if ($code -ge 400) { $edge = $true; break }   # 40x/50x = edge answered = DNS done
      } else {
        Log "edge probe - not reachable yet ($($_.Exception.Message))"
      }
    }
    Start-Sleep -Seconds 5
  }
  if ($edge) {
    Add-Content -Path $flag -Value (Get-Date -Format 'yyyy-MM-dd HH:mm:ss')
    Log 'FLAG WRITTEN - studio.pctechguyonline.com is LIVE'
    exit 0
  }
}
Log 'WATCH TIMEOUT (60 min) - DNS did not resolve'
exit 1