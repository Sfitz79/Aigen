# record-tiktok-demo.ps1
# Screen recording harness for the TikTok Content Posting API application screencast.
# Records the full desktop with ffmpeg (gdigrab), optionally with microphone audio.
#
# Usage (PowerShell):
#   .\scripts\record-tiktok-demo.ps1 -Seconds 300 -Output "C:\path\tiktok-demo.mp4"
#   .\scripts\record-tiktok-demo.ps1 -Seconds 300 -Output "C:\path\tiktok-demo.mp4" -WithAudio
#
# Notes:
#  - Records the FULL desktop. Minimise to a clean desktop, hide private windows
#    (email, banking, chat), and close browser tabs that aren't part of the demo.
#  - Press Ctrl+C in this PowerShell window to stop the recording early.
#    (ffmpeg will finalise the file on interrupt.)
#  - If -WithAudio fails because no microphone is detected, re-run without it
#    and add a voiceover later — clean screen + captions is acceptable to TikTok.

param(
    [int]    $Seconds   = 300,
    [string] $Output    = "$env:TEMP\opencode\tiktok-demo.mp4",
    [switch] $WithAudio,
    [string] $FfprobeCheck = $true
)

$ErrorActionPreference = 'Stop'
$ffmpeg = 'C:\Users\simon\AppData\Local\Microsoft\WinGet\Links\ffmpeg.exe'

if (-not (Test-Path $ffmpeg)) {
    throw "ffmpeg not found at $ffmpeg"
}

$outDir = Split-Path -Parent $Output
if ($outDir -and -not (Test-Path $outDir)) {
    New-Item -ItemType Directory -Path $outDir -Force | Out-Null
}

$ffArgs = @(
    '-hide_banner', '-loglevel', 'warning',
    '-f', 'gdigrab',
    '-framerate', '30',
    '-i', 'desktop',
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '23',
    '-pix_fmt', 'yuv420p'
)

if ($WithAudio) {
    # Auto-detect the default microphone via DirectShow device listing.
    $devices = & $ffmpeg -hide_banner -list_devices true -f dshow -i dummy 2>&1
    $mic = $devices | ForEach-Object { "$_" } | Where-Object { $_ -match 'Microphone|マイク|Mic' } | Select-Object -First 1
    if ($mic -and $mic -match '"([^"]+)"') {
        $micName = $Matches[1]
        Write-Host "Using microphone: $micName"
        $ffArgs += @('-f', 'dshow', '-i', "audio=$micName", '-c:a', 'aac', '-b:a', '128k', '-shortest')
    } else {
        Write-Host "WARN: No microphone detected. Recording screen only. Run without -WithAudio if this repeats." -ForegroundColor Yellow
    }
}

$ffArgs += @('-t', "$Seconds", '-y', $Output)

Write-Host "Recording for $Seconds seconds -> $Output"
Write-Host "Press Ctrl+C early to stop. Get into position — you have 5 seconds before capture starts..." -ForegroundColor Cyan
Start-Sleep -Seconds 5

& $ffmpeg @ffArgs
$code = $LASTEXITCODE
if ($code -eq 0 -or $code -eq 255) {
    $size = (Get-Item $Output).Length / 1MB
    Write-Host "Done. $Output ($([math]::Round($size,1)) MB)" -ForegroundColor Green
} else {
    Write-Host "ffmpeg exited with code $code — the file may still be usable." -ForegroundColor Yellow
}