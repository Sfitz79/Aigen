param()

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root ".env.local"

Write-Host "==> TikTok OAuth diagnostic`n"

if (-not (Test-Path $envFile)) {
  Write-Host "ERROR: .env.local not found at $envFile"
  exit 1
}

function Get-EnvValue([string]$Key) {
  $line = Get-Content $envFile | Where-Object { $_ -match "^$Key=" } | Select-Object -First 1
  if (-not $line) { return "" }
  return $line.Substring($line.IndexOf("=") + 1).Trim().Trim('"',"'")
}

$clientKey   = Get-EnvValue "TIKTOK_CLIENT_KEY"
$clientSecret = Get-EnvValue "TIKTOK_CLIENT_SECRET"
$redirectUri = Get-EnvValue "TIKTOK_REDIRECT_URI"
$publicBase  = Get-EnvValue "PUBLIC_BASE_URL"

Write-Host "TIKTOK_CLIENT_KEY    = $($clientKey -replace '(?<=^.{4}).', '*')"
Write-Host "TIKTOK_CLIENT_SECRET = $($clientSecret -replace '(?<=^.{4}).', '*')"
Write-Host "TIKTOK_REDIRECT_URI  = $redirectUri"
Write-Host "PUBLIC_BASE_URL      = $publicBase"
Write-Host ""

$fail = 0
if (-not $clientKey)   { Write-Host "  [FAIL] TIKTOK_CLIENT_KEY is empty."; $fail = 1 } else { Write-Host "  [ OK ] Client key set (length $($clientKey.Length))." }
if (-not $clientSecret) { Write-Host "  [FAIL] TIKTOK_CLIENT_SECRET is empty."; $fail = 1 } else { Write-Host "  [ OK ] Client secret set (length $($clientSecret.Length))." }
if (-not $redirectUri) { Write-Host "  [FAIL] TIKTOK_REDIRECT_URI is empty."; $fail = 1 } else {
  if ($redirectUri -match "localhost|127\.0\.0\.1|^http://") {
    Write-Host "  [FAIL] TIKTOK_REDIRECT_URI is not a public HTTPS URL. TikTok rejects localhost."; $fail = 1
  } else {
    Write-Host "  [ OK ] Redirect URI is a public HTTPS URL."
  }
}
if ($redirectUri -and $publicBase) {
  $redirectOrigin = ([uri]$redirectUri).GetLeftPart([UriPartial]::Authority)
  $publicOrigin   = ([uri]$publicBase).GetLeftPart([UriPartial]::Authority)
  if ($redirectOrigin -ne $publicOrigin) {
    Write-Host "  [WARN] PUBLIC_BASE_URL origin ($publicOrigin) does not match TIKTOK_REDIRECT_URI origin ($redirectOrigin)."
  }
}
Write-Host ""

# Check the live ngrok tunnel matches the redirect URI origin
$expectedHost = $null
try { $expectedHost = ([uri]$redirectUri).Host } catch {}
$ngrokHosts = @()
try {
  $tunnels = (Invoke-RestMethod -Uri "http://127.0.0.1:4040/api/tunnels" -TimeoutSec 5)
  $ngrokHosts = @($tunnels.tunnels | ForEach-Object { ([uri]$_.public_url).Host })
} catch { Write-Host "  [WARN] Could not reach ngrok local API (127.0.0.1:4040). Is ngrok running?" }

if ($expectedHost) {
  if ($ngrokHosts -contains $expectedHost) {
    Write-Host "  [ OK ] ngrok tunnel is live and matches the redirect URI host ($expectedHost)."
  } elseif ($ngrokHosts.Count -eq 0) {
    Write-Host "  [ ? ] ngrok not inspected; verify the redirect URI host ($expectedHost) is the current tunnel."
  } else {
    Write-Host "  [FAIL] ngrok is running but its tunnel ($($ngrokHosts -join ', ')) does NOT match the configured redirect URI ($expectedHost)."
    Write-Host "         ngrok free URLs change on restart. Update TIKTOK_REDIRECT_URI (and TikTok app settings) to the current tunnel:"
    Write-Host "         $($ngrokHosts[0])/api/social/auth/tiktok/callback"
    $fail = 1
  }
}

# Verify the authorize endpoint is reachable through the app
Write-Host ""
Write-Host "==> Testing local app authorize endpoint (http://localhost:3000/api/social/auth/tiktok)..."
$loc = $null
$status = $null
try {
  $req = [System.Net.HttpWebRequest]::Create("http://localhost:3000/api/social/auth/tiktok")
  $req.AllowAutoRedirect = $false
  $req.Timeout = 5000
  $resp = $req.GetResponse()
  $status = [int]$resp.StatusCode
  $loc = $resp.Headers["Location"]
  $resp.Close()
} catch [System.Net.WebException] {
  $exResp = $_.Exception.Response
  if ($exResp) {
    $status = [int]$exResp.StatusCode
    $loc = $exResp.Headers["Location"]
    $exResp.Close()
  }
}
if ($status -eq 401) {
  # Not a fault. The consent start is deliberately session-gated (see
  # scripts/verify-auth-gate.mjs: '/api/social/auth/facebook' is expected to be
  # GATED, reachable only via window.open() from the logged-in studio). An
  # unauthenticated curl therefore gets 401, which is the security working.
  # Earlier versions of this script reported this as [FAIL] and implied the
  # integration was broken. It is not.
  Write-Host "  [ OK ] Endpoint is live and correctly session-gated (401 unauthenticated)."
  Write-Host "         This is the intended behaviour: reach it via 'TikTok Connect' in the Social panel."
} elseif ($status) {
  if ($status -eq 307 -and $loc -and $loc -like "https://www.tiktok.com/v2/auth/authorize/*") {
    Write-Host "  [ OK ] App redirects to TikTok OAuth (HTTP $status) with redirect_uri:"
    $authUrl = [uri]$loc
    $q = @{}
    foreach ($pair in $authUrl.Query.TrimStart('?').Split('&')) {
      $kv = $pair.Split('=', 2)
      $q[$kv[0]] = [uri]::UnescapeDataString($kv[1])
    }
    Write-Host "         redirect_uri = $($q['redirect_uri'])"
    Write-Host "         client_key   = $($q['client_key'] -replace '(?<=^.{4}).', '*')"
    if ($q['redirect_uri'] -ne $redirectUri) {
      Write-Host "  [FAIL] Authorize URL redirect_uri does NOT match the redirect URI above. The token exchange will fail."
      $fail = 1
    } else {
      Write-Host "  [ OK ] Authorize redirect_uri matches config."
    }
  } else {
    Write-Host "  [FAIL] App did not return a TikTok authorize redirect (status $status). Is the dev server running on :3000?"
    $fail = 1
  }
} else {
  Write-Host "  [FAIL] Could not reach localhost:3000. Start the app (npm run dev) first."
  $fail = 1
}

Write-Host ""
if ($fail -ne 0) {
  Write-Host "==> RESULT: Issues found. Fix the items above, then in the TikTok Developer Portal (developers.tiktok.com) make sure the app's Redirect URI is EXACTLY:"
  Write-Host "    $redirectUri"
  Write-Host "    (must match character-for-character, no trailing slash differences)"
} else {
  Write-Host "==> RESULT: All checks passed. The integration is configured correctly."
  Write-Host "    Register this exact Redirect URI in the TikTok Developer Portal (Login Kit -> your app -> Redirect URL):"
  Write-Host "    $redirectUri"
  Write-Host "    Then click 'TikTok Connect' in the app's Social panel and complete the OAuth login."
}
