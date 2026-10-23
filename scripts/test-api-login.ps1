<#
    Safe API login check for the aigen studio.

    WHY THIS EXISTS: the earlier scratch scripts (test-api3/4/5/6/7.ps1) each
    hardcoded the live AUTH_PASSWORD in plaintext, in the repo working tree.
    That is a live credential sitting on disk in a file a `git add .` would
    sweep in, and a scan found the same secret in five separate files.

    This script reads the password from .env.local instead, so the capability
    survives without the secret being duplicated anywhere.

    Usage:  powershell -NoProfile -ExecutionPolicy Bypass -File scripts/test-api-login.ps1
#>

param(
    [string]$Base = 'http://localhost:3000'
)

$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$envFile = Join-Path $root '.env.local'

if (-not (Test-Path -LiteralPath $envFile)) {
    throw "No .env.local at $envFile - cannot read AUTH_PASSWORD."
}

$line = Get-Content -LiteralPath $envFile | Where-Object { $_ -match '^\s*AUTH_PASSWORD\s*=' } | Select-Object -First 1
if (-not $line) { throw 'AUTH_PASSWORD is not set in .env.local.' }

$password = ($line -replace '^\s*AUTH_PASSWORD\s*=\s*', '').Trim().Trim('"').Trim("'")
if (-not $password) { throw 'AUTH_PASSWORD is empty in .env.local.' }

# Log in and keep the session cookie. The API uses a signed `aigen_session`
# cookie, not a bearer token, so a plain token header returns 401.
$session = New-Object Microsoft.PowerShell.Commands.WebRequestSession
$body = @{ password = $password } | ConvertTo-Json
$login = Invoke-RestMethod -Method Post -Uri "$Base/api/auth/login" -Body $body -ContentType 'application/json' -WebSession $session
Write-Output "Login OK against $Base -> $($login | ConvertTo-Json -Compress)"

$health = Invoke-RestMethod -Uri "$Base/api/health" -TimeoutSec 20
Write-Output "Health: $($health | ConvertTo-Json -Compress)"

Write-Output "Session cookie present: $($session.Cookies.GetCookies($Base).Count -gt 0)"
