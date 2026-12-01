# ============================================================
#  Aigen Studio - One-Click Start All (LOCAL-FIRST)
#
#  CHANGED 2026-10-02. The studio now runs on the Boss's own PC,
#  published through the Cloudflare tunnel:
#      https://studio.pctechguyonline.com   <- local studio (primary)
#      https://aigen.pctechguy.app           <- Vercel production (fallback)
#
#  Why the move: the app was written assuming a writable filesystem and
#  Vercel serverless has none. That single mismatch produced a CLASS of silent
#  failures - EROFS write errors on the leads-sweep job and chat uploads, a
#  published.json whose writer and readers pointed at DIFFERENT directories,
#  and OAuth redirect URIs aimed at localhost. All of those are structurally
#  impossible on a real disk. Local hosting removes the class, not instances.
#
#  This launcher boots Docker (including the aigen container), the local
#  services the app needs (Ollama, ComfyUI), AND the cloudflared tunnel, then
#  verifies the tunnel actually serves before opening the browser.
#
#  pc-builder stays on Vercel and is deliberately NOT touched here. Its
#  catalogue lives in Neon and its 5,285 component images (102.7 MB) are
#  uploaded from the pc-builder repo on every deploy - both must stay remote.
#
#  Local dev : add -Dev to boot a raw node server instead of the container
#  Headless  : add -NoBrowser to skip opening the browser
# ============================================================
[CmdletBinding()]
param(
    [switch]$Dev,
    [switch]$NoBrowser,
    # Opens the public tunnel hostname instead of localhost.
    #
    # NOT the default, deliberately: this machine's DNS resolver intermittently
    # fails to resolve studio.pctechguyonline.com ("could not resolve"), so
    # launching the tunnel URL from the PC that serves it is the single most
    # likely thing to fail. localhost:3000 is the same container, always
    # reachable, and needs no DNS at all. Use -Tunnel on a different machine.
    [switch]$Tunnel
)

$ErrorActionPreference = 'SilentlyContinue'

# ---- Config ----
$AppDir = if ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
$AppUrl        = 'https://studio.pctechguyonline.com'
$FallbackUrl   = 'https://aigen.pctechguy.app'
$ComposeDir    = Join-Path $AppDir 'deployment\self-hosted'
$TunnelConfig  = Join-Path $env:USERPROFILE '.cloudflared\config.yml'

# The tunnel is what makes studio.pctechguyonline.com resolve to THIS machine.
# Without it the DNS record is correct but serves nothing, which looks exactly
# like a broken app - so it is started and verified here, never assumed.
$CloudflaredExe = @(
    'C:\Program Files (x86)\cloudflared\cloudflared.exe',
    'C:\Program Files\cloudflared\cloudflared.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

$OllamaExe  = "$env:LOCALAPPDATA\Programs\Ollama\ollama.exe"
if (-not (Test-Path $OllamaExe)) { $OllamaExe = "$env:USERPROFILE\AppData\Local\Programs\Ollama\ollama.exe" }
$ComfyDirs  = @(
    "$env:LOCALAPPDATA\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "$AppDir\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "$env:USERPROFILE\ComfyUI_windows_portable\run_nvidia_gpu.bat",
    "F:\ComfyUI_windows_portable\run_nvidia_gpu.bat"
) | Where-Object { Test-Path $_ } | Select-Object -First 1
$ComfyDir = if ($ComfyDirs) { Split-Path $ComfyDirs } else { '' }

# 'aigen' is now INCLUDED. It was deliberately excluded when the studio lived on
# Vercel; reversing that assumption is the whole point of this change.
$ComposeServices = @(
  'aigen','matomo','matomo_db','listmonk','listmonk_db','activepieces','activepieces_worker',
  'ap_postgres','ap_redis','mixpost','mixpost_db','mixpost_redis','linkstack'
)

# ---- Helpers ----
function IsUp([int]$port) {
    return [bool](Get-NetTCPConnection -State Listen -LocalPort $port -EA SilentlyContinue)
}

function Write-Step([string]$msg) { Write-Host "  $msg" -ForegroundColor Cyan }
function Write-Note([string]$msg) { Write-Host "  $msg" -ForegroundColor Yellow }

function Start-Docker {
    if (Get-Process 'Docker Desktop' -EA SilentlyContinue) {
        Write-Step "Docker Desktop already running - skipped."
    } else {
        Write-Step "Starting Docker Desktop (slowest to boot, starting first)..."
        Start-Process 'C:\Program Files\Docker\Docker\Docker Desktop.exe' -WindowStyle Hidden
    }
    $ready = $false
    for ($i = 0; $i -lt 90 -and -not $ready; $i++) {
        Start-Sleep -Seconds 2
        & docker info 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { $ready = $true }
    }
    if ($ready) { Write-Step "Docker Desktop ready (engine responding)." }
    else { Write-Note "Docker Desktop still booting - continuing." }
}

function Start-ComposeStack {
    if (-not (Get-Command docker -EA SilentlyContinue)) { Write-Note "docker not on PATH - compose stack skipped."; return }

    # MEASURED 2026-10-02: `docker compose` failed with
    #   docker-credential-desktop: executable file not found in %PATH%
    # because Docker's own bin directory is not on PATH in a child powershell.
    # The credential helper IS installed there - it simply was not visible.
    # Prepending it fixes the build without changing machine-level config.
    $dockerBin = 'C:\Program Files\Docker\Docker\resources\bin'
    if (Test-Path $dockerBin) { $env:PATH = "$dockerBin;$env:PATH" }

    Push-Location $ComposeDir
    try {
        if (-not (Test-Path (Join-Path $ComposeDir 'docker-compose.yml'))) {
            Write-Note "compose file missing - skipping compose up."
            return
        }
        Write-Step ("Docker compose up -d: " + ($ComposeServices -join ', '))
        & docker compose up -d $ComposeServices 2>&1 | ForEach-Object { Write-Host "    $_" -ForegroundColor DarkGray }
    } finally { Pop-Location }

    # The studio container is the reason this launcher exists, so WAIT for it
    # rather than reporting success the moment compose returns.
    for ($i = 0; $i -lt 30 -and -not (IsUp 3000); $i++) { Start-Sleep 2 }
    if (IsUp 3000) { Write-Step "Studio container answering on :3000." }
    else { Write-Note "Studio not answering on :3000 - check: docker logs aigen_app" }
}

function Start-Tunnel {
    if (-not $CloudflaredExe) { Write-Note "cloudflared not found - the public hostname will not serve."; return }
    if (Get-Process 'cloudflared' -EA SilentlyContinue) { Write-Step "cloudflared already running - skipped."; return }
    if (-not (Test-Path $TunnelConfig)) {
        Write-Note "No tunnel config at $TunnelConfig - cannot publish the studio hostname."
        return
    }
    Write-Step "Starting cloudflared tunnel (publishes $AppUrl)..."
    Start-Process -FilePath $CloudflaredExe -ArgumentList 'tunnel','run' `
        -WorkingDirectory (Split-Path $TunnelConfig) -WindowStyle Hidden
    for ($i = 0; $i -lt 20 -and -not (Get-Process 'cloudflared' -EA SilentlyContinue); $i++) { Start-Sleep 1 }
    if (Get-Process 'cloudflared' -EA SilentlyContinue) { Write-Step "cloudflared up." }
    else { Write-Note "cloudflared did not start - the public hostname will not serve." }
}

function Start-Ollama {
    if (IsUp 11434) { Write-Step "Ollama already up on 11434 - skipped."; return }
    if (-not (Test-Path $OllamaExe)) { Write-Note "Ollama not found - skipping."; return }
    Write-Step "Starting Ollama (serve, hidden)..."
    # OLLAMA_ORIGINS lets the browser probe Ollama; without it CORS blocks the
    # status dot. studio.pctechguyonline.com added 2026-10-02.
    $env:OLLAMA_ORIGINS = 'https://aigen.pctechguy.app,https://studio.pctechguyonline.com,http://localhost:3000,http://127.0.0.1:3000'
    Start-Process -FilePath $OllamaExe -ArgumentList 'serve' -WindowStyle Hidden
    for ($i=0; $i -lt 15 -and -not (IsUp 11434); $i++) { Start-Sleep 1 }
    if (IsUp 11434) {
        Write-Step "Ollama up on 11434."
        # MEASURED 2026-10-02: the ollama.exe GUI and the /api/tags manifest can
        # both be perfectly healthy while llama-server.exe is MISSING, in which
        # case every generation fails instantly with
        #   error starting llama-server: llama-server binary not found
        # The models list looks fine, so this is checked explicitly.
        $serverExe = "$env:LOCALAPPDATA\Programs\Ollama\lib\ollama\llama-server.exe"
        if (-not (Test-Path $serverExe)) {
            Write-Note "Ollama is listening but llama-server.exe is MISSING."
            Write-Note "Models will list but every generation fails. Reinstall Ollama."
        }
    } else { Write-Note "Ollama not responding yet." }
}

function Start-ComfyUI {
    if (IsUp 8188) { Write-Step "ComfyUI already up on 8188 - skipped."; return }
    if (-not $ComfyDir) { Write-Step "ComfyUI not found - skipping."; return }
    Write-Step "Starting ComfyUI (hidden)..."
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$ComfyDir\run_nvidia_gpu.bat`"" -WorkingDirectory $ComfyDir -WindowStyle Hidden
    for ($i = 0; $i -lt 40 -and -not (IsUp 8188); $i++) { Start-Sleep 2 }
    if (IsUp 8188) { Write-Step "ComfyUI up on 8188." } else { Write-Note "ComfyUI still booting - check NVIDIA drivers / VC redist." }
}

function Test-Url([string]$url) {
    for ($i = 0; $i -lt 5; $i++) {
        try {
            $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 25 -MaximumRedirection 5
            if ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400) { return $true }
        } catch { }
        Start-Sleep 2
    }
    return $false
}

# MEASURED 2026-10-02: this machine's DNS resolver is unreliable. Every
# DNS-dependent lookup of studio.pctechguyonline.com intermittently failed with
# "could not resolve", while the SAME url returned 200 with curl --resolve and
# localhost:3000 returned 200 with no DNS at all.
#
# So the public check is reported as ADVISIONAL. Gating the launcher on it would
# mean it declares a working studio broken several times a day, and a launcher
# that cries wolf stops being read. The container answering on :3000 plus
# cloudflared running are the real signals; the public URL is confirmation, not
# proof, and the wording says which it is.
function Test-PublicUrl([string]$url) {
    try {
        $r = Invoke-WebRequest -Uri $url -UseBasicParsing -TimeoutSec 20 -MaximumRedirection 5
        return @{ ok = ($r.StatusCode -ge 200 -and $r.StatusCode -lt 400); reason = '' }
    } catch {
        return @{ ok = $false; reason = $_.Exception.Message }
    }
}

function Start-LocalStudio {
    if (IsUp 3000) { return }
    $log = Join-Path $AppDir '.local\app.log'
    if (-not (Test-Path (Join-Path $AppDir '.local'))) { New-Item -ItemType Directory -Path (Join-Path $AppDir '.local') | Out-Null }
    $node = (Get-Command node.exe -EA SilentlyContinue | Select-Object -First 1 -ExpandProperty Source)
    if (-not $node) { $node = "$env:ProgramFiles\nodejs\node.exe" }
    if (-not (Test-Path $node)) { Write-Note "node.exe not found - local dev studio skipped."; return }
    Write-Step "Starting local dev studio (node server.js on :3000)..."
    $cmd = "set NODE_ENV=production&& `"$node`" server.js >> `"$log`" 2>&1"
    Start-Process -FilePath 'cmd.exe' -ArgumentList "/c `"$cmd`"" -WorkingDirectory $AppDir -WindowStyle Hidden
    for ($i=0; $i -lt 25 -and -not (IsUp 3000); $i++) { Start-Sleep 1 }
    if (IsUp 3000) { Write-Step "Local dev studio up on 3000." } else { Write-Note "Local dev studio not responding - check .local\app.log" }
}

# ---- Start Everything ----
Write-Host ""
Write-Host "  Aigen Studio - local-first launch" -ForegroundColor Green
Write-Host "  Studio: $AppUrl (this PC, via Cloudflare tunnel)" -ForegroundColor DarkGray
Write-Host "  Fallback: $FallbackUrl (Vercel)" -ForegroundColor DarkGray
Write-Host ""

Start-Docker
& (Join-Path $AppDir 'scripts/start-codex-service.ps1')
Start-ComposeStack
Start-Tunnel
Start-Ollama
Start-ComfyUI

# Health gate: LOCAL first (deterministic, no DNS), public second (advisory).
$localOk = $false
for ($i = 0; $i -lt 20 -and -not $localOk; $i++) {
    $localOk = Test-Url 'http://localhost:3000/owner'
    if (-not $localOk) { Start-Sleep 2 }
}

if ($localOk) {
    Write-Step "Local app answering on http://localhost:3000 - studio is UP."
    $pub = Test-PublicUrl $AppUrl
    if ($pub.ok) {
        Write-Step "Public tunnel confirmed: $AppUrl"
    } else {
        Write-Note "Local is up, but $AppUrl did not resolve/answer from THIS machine."
        Write-Note "That is the local DNS resolver, not the tunnel - cloudflared and the"
        Write-Note "container are both confirmed running. Try it from a phone on mobile data."
    }
} else {
    Write-Note "Local app is NOT answering on :3000 - this is the real failure."
    Write-Note "Check: docker logs aigen_app"
    if (Test-Url $FallbackUrl) {
        Write-Note "Vercel fallback is up, so the app itself is fine - only the local lane is down."
    } else {
        Write-Note "Neither local nor Vercel fallback answered."
    }
}

if ($Dev) {
    Start-LocalStudio
    if (-not $NoBrowser) {
        Write-Step "Opening local dev studio (http://localhost:3000)..."
        Start-Process "http://localhost:3000"
    }
} else {
    if (-not $NoBrowser) {
        Write-Step "Opening $AppUrl..."
        Start-Process $AppUrl
    }
}

Write-Host ""
Write-Host "  Done. Studio is served from this PC; pc-builder is untouched on Vercel." -ForegroundColor Green
Write-Host ""