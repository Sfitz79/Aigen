# ============================================================
#  SETUP CLOUDFLARE TUNNEL for Aigen Studio
#  Gives the studio a permanent branded URL:
#      https://studio.pctechguyonline.com  ->  http://localhost:3000
#  Durable fix for TikTok app review (Website URL must match video).
#  Also unblocks pc-builder COMFYUI_URL / AIGEN_URL (Vercel envs).
#
#  Steps (run as the Boss, one PowerShell window):
#    1.  powershell -ExecutionPolicy Bypass -File scripts\setup-cloudflare-tunnel.ps1
#    2.  When prompted, log in to Cloudflare in the browser that opens
#        (free account, one-time). This creates the tunnel + cert.
#    3.  Add the DNS record it prints at GoDaddy:
#        Name: studio  |  Type: CNAME  |  Value: <tunnel-id>.cfargotunnel.com
#    4.  Re-run this script - it will detect the DNS record and verify
#        https://studio.pctechguyonline.com serves the studio.
#  Idempotent. Safe to re-run.
# ============================================================
[CmdletBinding()]
param(
    [string] $Hostname = 'studio.pctechguyonline.com',
    [int]    $LocalPort = 3000
)

$ErrorActionPreference = 'Stop'
$Cloudflared = 'C:\Program Files (x86)\cloudflared\cloudflared.exe'
if (-not (Test-Path $Cloudflared)) {
    throw "cloudflared not found at $Cloudflared - run: winget install --id Cloudflare.cloudflared"
}

$cfDir = "$env:USERPROFILE\.cloudflared"
New-Item -ItemType Directory -Force -Path $cfDir | Out-Null
Push-Location $cfDir
try {
    # ---- 1. login (creates cert.pem tied to the Cloudflare account) ----
    if (-not (Test-Path "$cfDir\cert.pem")) {
        Write-Host "STEP 1: Opening Cloudflare login in your browser (one-time account auth)..." -ForegroundColor Yellow
        & $Cloudflared tunnel login
        if (-not (Test-Path "$cfDir\cert.pem")) {
            Write-Host "Login did not produce cert.pem. Re-run this script after completing the browser login." -ForegroundColor Red
            exit 1
        }
        Write-Host "Login OK - cert.pem created." -ForegroundColor Green
    } else {
        Write-Host "cert.pem already present - login skipped." -ForegroundColor Green
    }

    # ---- 2. tunnel create (uuid + credentials.json) ----
    $tunnelName = 'aigen-studio'
    $listOut = & $Cloudflared tunnel list 2>&1 | Out-String
    if ($listOut -match $tunnelName) {
        Write-Host "Tunnel '$tunnelName' already exists." -ForegroundColor Green
    } else {
        Write-Host "STEP 2: Creating tunnel '$tunnelName'..." -ForegroundColor Yellow
        & $Cloudflared tunnel create $tunnelName
        if ($LASTEXITCODE -ne 0) { throw "tunnel create failed" }
    }

    # ---- 3. get tunnel id from the list ----
    $listJson = & $Cloudflared tunnel list --output json 2>&1
    $tunnels = $listJson | ConvertFrom-Json
    $tunnel = $tunnels | Where-Object { $_.name -eq $tunnelName } | Select-Object -First 1
    if (-not $tunnel) { throw "tunnel '$tunnelName' not found after create" }
    $tunnelId = $tunnel.id
    Write-Host "Tunnel ID: $tunnelId" -ForegroundColor Cyan

    # ---- 4. write config.yml ----
    $config = @"
tunnel: $tunnelId
credentials-file: $cfDir\$tunnelId.json

ingress:
  - hostname: $Hostname
    service: http://localhost:$LocalPort
  - service: http_status:404

log-directory: $cfDir
"@
    Set-Content -LiteralPath "$cfDir\config.yml" -Value $config -Encoding ASCII
    Write-Host "Config written to $cfDir\config.yml" -ForegroundColor Green

    # ---- 5. DNS check ----
    Write-Host "`nSTEP 3: ADD THIS DNS RECORD AT GODADDY" -ForegroundColor Yellow
    Write-Host "----------------------------------------------------------" -ForegroundColor Yellow
    Write-Host ("  Name :  {0}" -f ($Hostname -replace '\.pctechguyonline\.com$', '')) -ForegroundColor White
    Write-Host "  Type :  CNAME" -ForegroundColor White
    Write-Host ("  Value:  {0}.cfargotunnel.com" -f $tunnelId) -ForegroundColor White
    Write-Host "  TTL  :  3600 (default)" -ForegroundColor White
    Write-Host "----------------------------------------------------------" -ForegroundColor Yellow
    Write-Host "IMPORTANT: Do NOT modify the existing www / apex records - they serve the live storefront." -ForegroundColor Red

    $resolved = $false
    try {
        $dns = Resolve-DnsName $Hostname -ErrorAction Stop
        $resolved = $dns -and ($dns -is [array] -or $dns.Name -eq $Hostname)
    } catch { $resolved = $false }
    if ($resolved) {
        Write-Host "DNS for $Hostname already resolves. Verifying tunnel edge..." -ForegroundColor Green
        try {
            $r = Invoke-WebRequest -Uri "https://$Hostname" -UseBasicParsing -TimeoutSec 20
            Write-Host "EDGE RESPONSE $($r.StatusCode) - tunnel live!" -ForegroundColor Green
        } catch {
            Write-Host "DNS resolves but edge not serving yet (propagation / tunnel not running)." -ForegroundColor Yellow
            Write-Host "Start the tunnel with:" -ForegroundColor White
            Write-Host ("  & `"{0}`" tunnel run {1}" -f $Cloudflared, $tunnelName) -ForegroundColor White
        }
    } else {
        Write-Host "`nDNS for $Hostname does NOT resolve yet." -ForegroundColor Yellow
        Write-Host "After adding the CNAME at GoDaddy, re-run this script to verify." -ForegroundColor Yellow
    }
}
finally {
    Pop-Location
}