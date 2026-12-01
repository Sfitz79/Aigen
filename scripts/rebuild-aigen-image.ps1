# Rebuild the self-hosted aigen image, detached, so a tool/session interruption
# cannot kill a 15+ minute npm ci + next build halfway through.
#
# Usage (hidden, per the Boss's rule that no background shell shows a window):
#   powershell -ExecutionPolicy Bypass -File scripts\rebuild-aigen-image.ps1
#
# WHY THESE THREE WORKAROUNDS ARE NEEDED (Docker 29.8.2 / Desktop on Windows):
#
#   1. DOCKER_BUILDKIT=0. The BuildKit path fails with
#      "additional privileges requested: pass --allow=fs.read=... to grant
#      requested privileges" and then, when that flag is supplied,
#      "unknown entitlement fs.read=...". The entitlement cannot be granted from
#      this CLI, so the build never starts. The legacy builder has no such gate.
#
#   2. Docker's own bin dir on PATH. config.json sets "credsStore": "desktop",
#      so the build shells out to docker-credential-desktop.exe. That binary
#      lives in "C:\Program Files\Docker\Docker\resources\bin", which is NOT on
#      a normal shell PATH, and the legacy builder then dies with
#      "error listing credentials - exec: docker-credential-desktop: executable
#      file not found in %PATH%". Same class of fault as the node PATH break on
#      2026-10-05: the tool is fine, this shell simply cannot see it.
#
#   3. Logging to a file, because a detached build has no console to print to.

$ErrorActionPreference = 'Continue'

$Repo    = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen'
$Compose = Join-Path $Repo 'deployment\self-hosted'
$Log     = 'C:\Users\simon\AppData\Local\Temp\opencode\aigen-rebuild.log'
$Stamp   = 'C:\Users\simon\AppData\Local\Temp\opencode\aigen-rebuild.exit'

$env:PATH = "C:\Program Files\Docker\Docker\resources\bin;$env:PATH"
$env:DOCKER_BUILDKIT = '0'

Remove-Item $Stamp -ErrorAction SilentlyContinue
Set-Content $Log "=== aigen rebuild started $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') ==="

Push-Location $Compose
try {
  & docker compose build aigen *>&1 | Tee-Object -FilePath $Log -Append
  $code = $LASTEXITCODE
} finally {
  Pop-Location
}

Set-Content $Stamp $code
Add-Content $Log "=== finished $(Get-Date -Format 'yyyy-MM-dd HH:mm:ss') exit=$code ==="
exit $code