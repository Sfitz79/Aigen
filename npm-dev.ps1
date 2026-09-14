# Quick dev startup with frontend proxy
param(
    [switch]$SkipInstall
)

Write-Host "Starting dev environment with hot reload + API proxy..." -ForegroundColor Cyan

# Install dependencies if needed
if (-not $SkipInstall) {
    $backendModules = Test-Path "backend\node_modules"
    $frontendModules = Test-Path "frontend\node_modules"

    if (-not $backendModules -or -not $frontendModules) {
        Write-Host "Installing dependencies..." -ForegroundColor Yellow
        if (-not $backendModules) { Push-Location backend; npm install; Pop-Location }
        if (-not $frontendModules) { Push-Location frontend; npm install; Pop-Location }
    }
}

Write-Host "`nStarting backend..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD\backend'; npm run dev" -WindowStyle Normal

Start-Sleep -Seconds 2

Write-Host "Starting frontend..." -ForegroundColor Green
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$PWD\frontend'; npm run dev" -WindowStyle Normal

Write-Host "`nURLs:" -ForegroundColor Cyan
Write-Host "  Backend:  http://localhost:3001" -ForegroundColor Yellow
Write-Host "  Frontend: http://localhost:5173" -ForegroundColor Yellow
Write-Host "`nClose the terminal windows to stop each server." -ForegroundColor DarkGray