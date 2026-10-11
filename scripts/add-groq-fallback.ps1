<#
  Add the Groq free-tier key as the CLOUD FALLBACK for the Genie's LLM chain.

  WHY A SCRIPT RATHER THAN "just paste it in the chat":
  secrets pasted into a chat transcript end up in the transcript. That is
  exactly how the Meta page/Instagram tokens got exposed earlier. This script
  reads the key from a file on disk instead, so it never passes through a
  conversation.

  USAGE (run this yourself in PowerShell, NOT through the agent):

    1. Get a key:  https://console.groq.com/keys   (free, no card)
    2. Save it to a file WITHOUT the key on the command line, e.g. open
       Notepad, paste ONLY the key (gsk_...), save as:

         $env:TEMP\groq-key.txt

    3. Run:
         powershell -NoProfile -ExecutionPolicy Bypass -File .\scripts\add-groq-fallback.ps1

  The script appends to .env.local:

    CLOUD_API_URL=https://api.groq.com/openai/v1/chat/completions
    CLOUD_API_KEY=<the key>
    CLOUD_MODEL=llama-3.3-70b-versatile

  It does NOT restart the container - the Boss runs that afterwards, after
  reviewing the diff, so nothing changes behind his back.

  Free-tier limits are per-model and tight (measured from Groq docs, Jun 2026):
  llama-3.3-70b-versatile = 30 RPM / 1K RPD / 12K TPM. That is ample for a
  FALLBACK that only fires when local Ollama is unreachable - it is not a
  primary lane, and the breaker/chain treats a 429 as a normal failure.
#>
[CmdletBinding()]
param(
  [string]$KeyFile,
  [string]$EnvFile,
  [string]$Model   = 'llama-3.3-70b-versatile'
)

$ErrorActionPreference = 'Stop'

# Resolve defaults in the BODY, not the param block.
# $PSScriptRoot is empty inside a param() default when the script is invoked as a
# plain file, which made `Join-Path $PSScriptRoot '..\.env.local'` throw
# "cannot bind argument to parameter 'Path' because it is an empty string" - and the
# bug was invisible in testing because every test passed -EnvFile explicitly.
if ([string]::IsNullOrWhiteSpace($KeyFile)) { $KeyFile = Join-Path $env:TEMP 'groq-key.txt' }
if ([string]::IsNullOrWhiteSpace($EnvFile)) { $EnvFile = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\.env.local' }
$EnvFile = [System.IO.Path]::GetFullPath($EnvFile)

if (-not (Test-Path -LiteralPath $KeyFile)) {
  throw "Key file not found: $KeyFile`nCreate it first (Notepad is fine) containing ONLY your Groq key."
}

$key = (Get-Content -LiteralPath $KeyFile -Raw).Trim()
# Strip quotes if the Boss pasted them, and drop a stray trailing newline.
$key = $key.Trim('"', "'").Trim()

if ([string]::IsNullOrWhiteSpace($key)) { throw "Key file is empty: $KeyFile" }
if ($key.Length -lt 20)  { throw "Key looks too short to be a real Groq key ($($key.Length) chars). Expected ~50+ starting gsk_." }

if (-not (Test-Path -LiteralPath $EnvFile)) { throw "Env file not found: $EnvFile" }

# ---- BACKUP -----------------------------------------------------------------
$backup = "$EnvFile.bak-$(Get-Date -Format 'yyyyMMdd-HHmmss')"
Copy-Item -LiteralPath $EnvFile -Destination $backup -Force
Write-Host "Backup written: $backup"

# ---- WRITE, REPLACING ANY EXISTING VALUES ------------------------------------
$lines = Get-Content -LiteralPath $EnvFile
$set = @{
  'CLOUD_API_URL'  = 'https://api.groq.com/openai/v1/chat/completions'
  'CLOUD_API_KEY'  = $key
  'CLOUD_MODEL'    = $Model
}

$seen = @{}
$out = foreach ($line in $lines) {
  $m = [regex]::Match($line, '^([A-Z0-9_]+)=')
  if ($m.Success -and $set.ContainsKey($m.Groups[1].Value)) {
    $k = $m.Groups[1].Value
    $seen[$k] = $true
    "$k=$($set[$k])"
  } else {
    $line
  }
}
foreach ($k in $set.Keys) {
  if (-not $seen[$k]) { $out += "$k=$($set[$k])" }
}
Set-Content -LiteralPath $EnvFile -Value $out

# ---- VERIFY: re-read and confirm, never print the key ------------------------
$check = Get-Content -LiteralPath $EnvFile

# Compare by splitting on the FIRST '=' only. The earlier version used a hardcoded
# Substring(15) for CLOUD_API_KEY, which is wrong ('CLOUD_API_KEY=' is 15 chars, so
# the value starts at index 15) and silently reported a perfect write as a failure.
# Every comparison now strips the key name rather than counting characters.
function Get-EnvValue([string]$line, [string]$name) {
  $prefix = "$name="
  if ($line.StartsWith($prefix)) { return $line.Substring($prefix.Length) }
  return $null
}

$urlOk = $false; $keyOk = $false; $mdlOk = $false
foreach ($l in $check) {
  $v = Get-EnvValue $l 'CLOUD_API_URL';  if ($null -ne $v) { $urlOk = ($v -eq $set['CLOUD_API_URL']) }
  $v = Get-EnvValue $l 'CLOUD_API_KEY';  if ($null -ne $v) { $keyOk = ($v -eq $key) }
  $v = Get-EnvValue $l 'CLOUD_MODEL';    if ($null -ne $v) { $mdlOk = ($v -eq $set['CLOUD_MODEL']) }
}

# Exactly one line must define each key - a duplicate would silently win in
# dotenv semantics depending on parser, so treat that as a failure too.
$dupes = @('CLOUD_API_URL','CLOUD_API_KEY','CLOUD_MODEL') | ForEach-Object {
  $n = "$_="
  @($check | Where-Object { $_.StartsWith($n) }).Count
} | Where-Object { $_ -ne 1 }

Write-Host ''
Write-Host "  CLOUD_API_URL set : $urlOk"
Write-Host "  CLOUD_API_KEY set : $keyOk   (length $($key.Length), value not printed)"
Write-Host "  CLOUD_MODEL set   : $mdlOk   ($Model)"
if ($dupes) { Write-Host "  DUPLICATE LINES   : $($dupes -join ', ') (each key must appear exactly once)" }
if (-not ($urlOk -and $keyOk -and $mdlOk) -or $dupes) { throw 'Verification failed - restore from the backup above.' }

Write-Host ''
Write-Host 'NEXT: restart the aigen container so it picks up the new env, then verify:'
Write-Host '  docker compose -f deployment\self-hosted\docker-compose.yml up -d --no-deps aigen'
Write-Host ''
Write-Host 'The Genie keeps Ollama as the PRIMARY. Groq only fires when local Ollama is unreachable.'
Write-Host 'Note: .local\settings.json OVERRIDES .env.local (config.js:388). If it pins llmProvider,'
Write-Host 'that only affects WHICH provider is primary - CLOUD_API_* is read from env, so it applies.'