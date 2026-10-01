# ============================================================
#  CAPTURE STUDIO SCREENS - Vercel-hosted app (Vercel-first)
#
#  Screenshots the PRODUCTION studio at https://aigen.pctechguy.app
#  using headless Edge with the recipe that actually works:
#    - a FRESH Edge profile per run (stale profiles / lock files
#      caused zero-byte dumps before),
#    - a real Chrome/Edge user-agent (headless UA gets empty DOMs),
#    - --virtual-time-budget 30000 so the client-side SPA settles,
#    - a 420x900 phone viewport (TikTok/Reels framing).
#
#  Usage:
#    .\scripts\capture-studio-screens.ps1
#    .\scripts\capture-studio-screens.ps1 -OutDir $env:TEMP\tt-demo-shots2 -Viewport "1080,1920" -Routes "/,/social"
#
#  Outputs <route-slug>.png per route. Exit 0 on any capture, 1 if none.
# ============================================================
[CmdletBinding()]
param(
    [string]$BaseUrl = 'https://aigen.pctechguy.app',
    [string]$Routes = '/,/social',
    [string]$Viewport = '420,900',
    [string]$OutDir = "$env:TEMP\opencode\studio-screens",
    [switch]$KeepProfile
)

$ErrorActionPreference = 'Continue'
$Edge = @(
    'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe',
    'C:\Program Files\Microsoft\Edge\Application\msedge.exe'
) | Where-Object { Test-Path $_ } | Select-Object -First 1

if (-not $Edge) { throw "msedge.exe not found - install Microsoft Edge." }

New-Item -ItemType Directory -Force -Path $OutDir | Out-Null
$profile = Join-Path $env:TEMP ("edge-shot-{0}" -f [guid]::NewGuid().ToString('N'))
$ua = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36'
$captured = 0

try {
    foreach ($r in ($Routes -split ',' | Where-Object { $_ })) {
        $slug = ($r -replace '[^A-Za-z0-9]+', '-').Trim('-')
        if (-not $slug) { $slug = 'root' }
        $out = Join-Path $OutDir "$slug.png"
        $url = $BaseUrl.TrimEnd('/') + $r

        Write-Host "  Capturing $url -> $out" -ForegroundColor Cyan
        # 2>&1 | Out-Null swallows Edge's stderr noise (Chrome logs to stderr;
        # on PS 5.1 a naive 2>$null with EAP=Stop turns it into a terminating
        # NativeCommandError and kills the whole capture loop).
        & $Edge --headless=new --disable-gpu --no-sandbox `
            --user-data-dir="$profile" `
            --user-agent="$ua" `
            --window-size="$Viewport" `
            --virtual-time-budget=30000 `
            --hide-scrollbars `
            --screenshot="$out" `
            "$url" 2>&1 | Out-Null

        if (Test-Path -LiteralPath $out) {
            $size = (Get-Item -LiteralPath $out).Length
            if ($size -gt 5000) {
                Write-Host "    OK - $([math]::Round($size/1KB,1)) KB" -ForegroundColor Green
                $captured++
            } else {
                Write-Host "    WARN - file only $size bytes (blank?) - keeping for inspection." -ForegroundColor Yellow
                $captured++
            }
        } else {
            Write-Host "    FAIL - no screenshot produced for $url" -ForegroundColor Red
        }
    }
} finally {
    if (-not $KeepProfile -and (Test-Path -LiteralPath $profile)) {
        Remove-Item -LiteralPath $profile -Recurse -Force -ErrorAction SilentlyContinue
    }
}

Write-Host ""
Write-Host "  Captured $captured screenshot(s) to $OutDir" -ForegroundColor Green
exit $(if ($captured -gt 0) { 0 } else { 1 })