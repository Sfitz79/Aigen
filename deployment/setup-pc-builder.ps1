# PC Builder — Composer Package Setup
# Run this script to install Filament PHP, Spatie Permission, and Laravel Octane
# Prerequisite: Fix Composer SSL issue first (see notes below)

Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  PC Builder — Composer Setup" -ForegroundColor Cyan
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""

# Check if Composer can reach Packagist
Write-Host "Testing Composer SSL connection..." -ForegroundColor Yellow
$testResult = composer diagnose 2>&1
if ($LASTEXITCODE -ne 0) {
    Write-Host ""
    Write-Host "Composer SSL issue detected!" -ForegroundColor Red
    Write-Host ""
    Write-Host "To fix this, try one of:" -ForegroundColor Yellow
    Write-Host "  1. Run: composer diagnose" -ForegroundColor White
    Write-Host "  2. Download cacert.pem: https://curl.se/ca/cacert.pem" -ForegroundColor White
    Write-Host "  3. Set: composer config --global cafile C:\path\to\cacert.pem" -ForegroundColor White
    Write-Host "  4. Or disable TLS: composer config --global disable-tls true" -ForegroundColor White
    Write-Host ""
    Write-Host "Once fixed, run this script again." -ForegroundColor Yellow
    exit 1
}

Write-Host ""
Write-Host "Installing Filament PHP (admin panel)..." -ForegroundColor Green
composer require filament/filament

Write-Host ""
Write-Host "Installing Spatie Laravel-Permission (roles & permissions)..." -ForegroundColor Green
composer require spatie/laravel-permission

Write-Host ""
Write-Host "Installing Laravel Octane (performance)..." -ForegroundColor Green
composer require laravel/octane

Write-Host ""
Write-Host "Installing Spatie Laravel-Sitemap (auto sitemap)..." -ForegroundColor Green
composer require spatie/laravel-sitemap

Write-Host ""
Write-Host "Running migrations for Spatie Permission..." -ForegroundColor Green
php artisan vendor:publish --provider="Spatie\Permission\PermissionServiceProvider"
php artisan migrate

Write-Host ""
Write-Host "Publishing Filament config..." -ForegroundColor Green
php artisan filament:install --panels

Write-Host ""
Write-Host "========================================" -ForegroundColor Cyan
Write-Host "  Setup complete!" -ForegroundColor Green
Write-Host "========================================" -ForegroundColor Cyan
Write-Host ""
Write-Host "Next steps:" -ForegroundColor Yellow
Write-Host "  1. Create Filament admin user: php artisan make:filament-user" -ForegroundColor White
Write-Host "  2. Create Resources for: Component, Category, Order, Build, SoftwareProduct" -ForegroundColor White
Write-Host "  3. Add role middleware to routes" -ForegroundColor White
Write-Host "  4. Test Octane: php artisan octane:start" -ForegroundColor White
