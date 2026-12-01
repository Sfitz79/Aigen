#requires -Version 5.1
<#
.SYNOPSIS
  Points the aigen Vercel project at Neon, then redeploys and verifies durability.

.DESCRIPTION
  aigen has 72 production environment variables and not one database credential,
  which is why the R&D scout, the org chart and the marketing draft queue all
  lost their state on every cold start. This script adds DATABASE_URL from the
  existing Neon connection settings and then proves the result.

  The password is read from pc-builder's .env.production.neon and piped straight
  into the Vercel CLI, so it is never echoed, never written to a file, and never
  appears in the transcript.

  Notes learned the hard way, both encoded below:
    - `vercel env add` REFUSES an existing name and has no --force, so an update
      is `env rm` then `env add`. The rm is therefore harmless to run twice.
    - A failed redirect can make a SUCCESSFUL add look unverified, so this script
      confirms with `vercel env ls` rather than trusting an exit code.
    - The POOLED Neon host (ep-*.pooler.*) FAILS with @neondatabase/serverless
      ("fetch failed"); the direct host (ep-*.c-*.aws.neon.tech) works and
      handled 10 concurrent queries in 79ms. The direct host is used, and that
      was measured rather than assumed.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\activate-neon.ps1
#>

$ErrorActionPreference = 'Continue'

# The Vercel CLI is an npm shim that spawns its own shell and invokes bare
# `node`. On this machine node is not on that shell's PATH, so the shim dies
# with '"node" is not recognized as an internal or external command' - and the
# env var silently never gets set. Prepending node to PATH here is what makes
# the CLI work from a PowerShell script at all.
$NodeDir = 'C:\Program Files\nodejs'
if (Test-Path $NodeDir) { $env:PATH = "$NodeDir;$env:PATH" }

$Repo    = 'C:\Users\simon\OneDrive\PCTECHGUY\aigen'
$NeonEnv = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder\.env.production.neon'
$Node    = 'C:\Program Files\nodejs\node.exe'
$Vercel  = "$env:APPDATA\npm\vercel.cmd"

function Get-NeonVar([string]$file, [string]$key) {
  $raw = Get-Content -LiteralPath $file -Raw
  $m = [regex]::Match($raw, "(?m)^\s*$key\s*=\s*`"?([^`"\r\n]*)`?")
  if (-not $m.Success) { throw "Could not read $key from $file" }
  $m.Groups[1].Value.Trim()
}

if (-not (Test-Path -LiteralPath $NeonEnv)) { throw "Missing $NeonEnv" }
if (-not (Test-Path -LiteralPath $Vercel))  { throw "Missing Vercel CLI at $Vercel" }

# ---- Build the connection string. Never printed. ----------------------------
$user = Get-NeonVar $NeonEnv 'DB_USERNAME'
$pass = Get-NeonVar $NeonEnv 'DB_PASSWORD'
$host_ = Get-NeonVar $NeonEnv 'DB_HOST'      # direct host, NOT DB_POOLED_HOST
$db   = Get-NeonVar $NeonEnv 'DB_DATABASE'

$dbUrl = "postgresql://${user}:${pass}@${host_}:5432/${db}?sslmode=require"
Write-Host "connection string built for host $host_ (password not shown)"

# ---- Sanity check the schema is actually there before wiring the app --------
Write-Host "`n1. Verifying the schema exists in Neon" -ForegroundColor Cyan
& $Node "$Repo\scripts\seed-neon.mjs" --url $dbUrl
if ($LASTEXITCODE -ne 0) { throw "Neon verification failed - not touching Vercel env." }

# ---- Set the env var --------------------------------------------------------
Write-Host "`n2. Setting DATABASE_URL on the aigen Vercel project" -ForegroundColor Cyan
# rm first: `vercel env add` refuses an existing name.
& $Vercel env rm DATABASE_URL production --yes --cwd $Repo 2>&1 | Out-Null
$dbUrl | & $Vercel env add DATABASE_URL production --cwd $Repo

# Confirm rather than trust the exit code.
$listed = & $Vercel env ls production --cwd $Repo 2>&1 | Select-String 'DATABASE_URL'
if (-not $listed) { throw "DATABASE_URL is NOT in the production env - stopping before deploy." }
Write-Host "confirmed in production env: $($listed.Line.Trim())" -ForegroundColor Green

# ---- Redeploy ---------------------------------------------------------------
Write-Host "`n3. Redeploying" -ForegroundColor Cyan
& $Vercel deploy --prod --yes --cwd $Repo 2>&1 | Select-String 'message.*ready' | ForEach-Object { $_.Line.Trim() }

# ---- Prove it, don't assume it ----------------------------------------------
Write-Host "`n4. Proving durability on the live site" -ForegroundColor Cyan
$deadline = (Get-Date).AddMinutes(4)
$durable = $false
while ((Get-Date) -lt $deadline) {
  Start-Sleep -Seconds 10
  try {
    $g = Invoke-RestMethod -Uri 'https://aigen.pctechguy.app/api/health/storage' -TimeoutSec 30
  } catch { continue }
  if ($g.durable) {
    Write-Host "  GET  /api/health/storage -> durable:true, stateDocuments=$($g.stateDocuments)" -ForegroundColor Green
    try {
      $p = Invoke-RestMethod -Method Post -Uri 'https://aigen.pctechguy.app/api/health/storage' -TimeoutSec 60
      if ($p.ok) {
        Write-Host "  POST /api/health/storage -> wrote, read back, VERIFIED" -ForegroundColor Green
        $durable = $true
      } else {
        Write-Host "  POST /api/health/storage -> ok:false $($p.error)" -ForegroundColor Red
      }
    } catch { Write-Host "  POST round trip failed: $($_.Exception.Message)" -ForegroundColor Red }
    break
  }
  Write-Host "  still on the old deployment (durable:false) - waiting for the new one..."
}

if (-not $durable) {
  Write-Host "`nDurability NOT confirmed. Check the deployment status before trusting it." -ForegroundColor Red
  exit 1
}

Write-Host "`nDone. State now lives in Neon and survives cold starts." -ForegroundColor Green
Write-Host "Verify the features:"
Write-Host "  /development                     - 10 departments, 16 members"
Write-Host "  /api/rd-scout                    - runCount must not reset to 0"
Write-Host "  /api/boss-inbox                  - 3 drafts awaiting your image"