$ErrorActionPreference = 'Stop'
$repoDir = Split-Path $PSScriptRoot
if (Get-NetTCPConnection -State Listen -LocalPort 11436 -ErrorAction SilentlyContinue) { return }
$nodeExe = (Get-Command node -ErrorAction Stop).Source
$codex = Get-Command codex -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
if ($codex) {
    $env:AIGEN_CODEX_EXECUTABLE = $codex.Source
} else {
    # Logon tasks can start before the desktop app's executable is on PATH.
    $bin = Join-Path $env:LOCALAPPDATA 'OpenAI/Codex/bin'
    $installed = Get-ChildItem -LiteralPath $bin -Directory -ErrorAction SilentlyContinue |
        Sort-Object LastWriteTime -Descending |
        ForEach-Object { Join-Path $_.FullName 'codex.exe' } |
        Where-Object { Test-Path -LiteralPath $_ -PathType Leaf } |
        Select-Object -First 1
    if (-not $installed) { throw 'Codex CLI is unavailable to the citation bridge.' }
    $env:AIGEN_CODEX_EXECUTABLE = $installed
}
$logDir = Join-Path $repoDir '.local'
New-Item -ItemType Directory -Force -Path $logDir | Out-Null
Start-Process -FilePath $nodeExe -ArgumentList 'scripts/host-codex-service.cjs' -WorkingDirectory $repoDir -WindowStyle Hidden -RedirectStandardOutput (Join-Path $logDir 'codex-service.out.log') -RedirectStandardError (Join-Path $logDir 'codex-service.err.log') | Out-Null
Write-Host 'Local Codex citation service started. Uses the Windows ChatGPT sign-in.'
