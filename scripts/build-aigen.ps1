# Builds aigen with the LEGACY Docker builder, bypassing a BuildKit permission wall.
#
# WHY THIS EXISTS
# ---------------
# `docker compose build` fails intermittently with:
#
#   additional privileges requested: pass "--allow=fs.read=<...>\Dockerfile"
#   to grant requested privileges
#
# That is BuildKit refusing to read the build context. It is NOT a problem with the
# Dockerfile, the compose file, or the source - the identical build succeeds with the
# legacy builder. It was verified intermittent: one BuildKit build succeeded moments
# after Docker Desktop auto-restarted, then the very next one was refused again.
#
# Ports 2375 and 12434 are NOT a way around it:
#   - 2375 is not listening at all.
#   - 12434 IS listening, but it is Docker Model Runner (LLM inference). Only
#     /version answers; /containers/json, /_ping and /info all return 404. It is
#     not the Docker Engine API.
# The real daemon is the named pipe, which works fine. The blocker is purely
# BuildKit's context access.
#
# The proper fix is granting Docker Desktop file access to the project folder in
# Docker Desktop > Settings > Resources > File sharing. Until that is done, use this.
#
# Usage:  pwsh -File scripts/build-aigen.ps1
param([switch]$Recreate)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
$composeDir = Join-Path $root "deployment\self-hosted"

Write-Host "Building aigen with the legacy builder (BuildKit context access is blocked)..."
$env:DOCKER_BUILDKIT = "0"

Push-Location $composeDir
try {
    docker compose build aigen
    if ($LASTEXITCODE -ne 0) { throw "docker compose build failed (exit $LASTEXITCODE)" }

    # Prove the image is actually correct before it goes anywhere near production.
    # A build that succeeds can still bake a bad package.json - that is exactly how a
    # broken image reached production once already.
    Write-Host "`nVerifying the built image..." -ForegroundColor Cyan
    # Single quotes inside the JS only. Nested double quotes get mangled as the string
    # is passed through docker's argv, which silently produced an eval error before.
    $checks = @(
        @{ name = "package.json type"; want = "ABSENT"; cmd = "require('/app/package.json').type || 'ABSENT'" },
        @{ name = "llm.js loads";      want = "OK";     cmd = "import('/app/src/lib/llm.js').then(()=>console.log('OK')).catch(e=>console.log('FAIL '+e.code))" }
    )
    $bad = 0
    foreach ($c in $checks) {
        # Node writes the MODULE_TYPELESS_PACKAGE_JSON warning to STDERR. With
    # $ErrorActionPreference = "Stop" a native command's stderr becomes a
    # terminating error, so it is relaxed for this call only.
    $prevEap = $ErrorActionPreference
    $ErrorActionPreference = "Continue"
    $out = docker run --rm --entrypoint node self-hosted-aigen:latest -p $c.cmd 2>&1 |
        Where-Object { "$_" -notmatch 'Warning:|^\(node:' } |
        ForEach-Object { "$_" } | Where-Object { $_.Trim() -ne '' }
    $ErrorActionPreference = $prevEap
    $got = if ($out) { ($out | Select-Object -Last 1).Trim() } else { "<no output>" }
        $ok = $got -eq $c.want
        if (-not $ok) { $bad++ }
        Write-Host ("  {0,-20} {1}  (got: {2})" -f $c.name, $(if ($ok) { "PASS" } else { "FAIL" }), $got)
    }
    if ($bad -gt 0) {
        Write-Host "`nIMAGE VERIFICATION FAILED - not deploying. The source is wrong, not just the build." -ForegroundColor Red
        exit 1
    }

    if ($Recreate) {
        Write-Host "`nRecreating the container..." -ForegroundColor Cyan
        docker compose up -d aigen
        Start-Sleep -Seconds 30
        $status = (docker ps --filter "name=aigen_app" --format "{{.Status}}").Trim()
        $restarts = (docker inspect aigen_app --format "{{.RestartCount}}").Trim()
        Write-Host "  container : $status"
        Write-Host "  restarts  : $restarts"
    } else {
        Write-Host "`nImage built and verified. Run with -Recreate to deploy it."
    }
} finally {
    Pop-Location
    Remove-Item Env:\DOCKER_BUILDKIT -ErrorAction SilentlyContinue
}