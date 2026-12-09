[CmdletBinding()]
param([switch]$Preview, [switch]$Retailer, [switch]$Scheduled, [int]$MaxRetailerMinutes = 85)

$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'aigen-scheduled-window.ps1')
if ($Scheduled -and !(Test-AigenScheduledWindow)) {
    Write-Output 'Scheduled pricing refresh skipped outside 23:00–09:00 Europe/London.'
    return
}
$state = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\.local\supplier-feed-intake'))
$destination = 'C:\Users\simon\WebstormProjects\pc-builder\Price Feeds'
$store = 'C:\Users\simon\OneDrive\Documents\ChatGPT\PCTG\shopify-store'
$builder = 'C:\Users\simon\OneDrive\PCTECHGUY\pc-builder'
$python = 'C:\Program Files\Python311\python.exe'
$powershell = Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'
$docker = 'C:\Program Files\Docker\Docker\resources\bin\docker.exe'
$env:Path = "$(Split-Path $docker);$env:Path"
$containerDir = "/tmp/aigen-pricing-$([guid]::NewGuid().ToString('N'))"
$kind = if ($Retailer) { 'retailer' } else { 'supplier' }
$taskName = if ($Retailer) { 'PCTG Aigen Retailer Pricing 6AM' } else { 'PCTG Aigen Supplier Pricing 8AM' }
$log = Join-Path $state $(if ($Retailer) { 'retailer-pricing-refresh.log' } else { 'pricing-refresh.log' })
$failed = $false
$partial = $false
$stages = [ordered]@{}
$workflowStarted = [datetimeoffset]::UtcNow
$eligible = @{}
$mutex = [Threading.Mutex]::new($false, 'Local\PCTG-Aigen-Pricing')
$locked = $false

function Write-WorkforceReceipt($Status, $Note) {
    if ($Preview) { return }
    $folder = Join-Path $state '..\host-bridge'
    [IO.Directory]::CreateDirectory($folder) | Out-Null
    $next = (Get-ScheduledTaskInfo -TaskName $taskName -ErrorAction SilentlyContinue).NextRunTime
    $finishedAt = if ($Status -ne 'running') { [datetimeoffset]::UtcNow.ToString('o') }
    $nextRunAt = if ($next -and $next.Year -ge 2000) { $next.ToUniversalTime().ToString('o') }
    $data = [ordered]@{
        status = $Status; note = $Note; startedAt = $workflowStarted.ToString('o')
        finishedAt = $finishedAt
        nextRunAt = $nextRunAt
        stages = $stages
    }
    $file = Join-Path $folder "$kind-pricing.json"
    $tmp = "$file.$([guid]::NewGuid()).tmp"
    [IO.File]::WriteAllText($tmp, ($data | ConvertTo-Json -Depth 9))
    if ([IO.File]::Exists($file)) { [IO.File]::Replace($tmp, $file, "$file.bak") }
    else { [IO.File]::Move($tmp, $file) }
}

function Record($Text) {
    Write-Output $Text
    Add-Content -LiteralPath $log -Value $Text -Encoding UTF8
}

function Assert-ScheduledPricingWindow {
    if ($Scheduled -and !(Test-AigenScheduledWindow)) {
        throw 'The scheduled window closed before the next pricing stage. Resume at the next scheduled run or run manually.'
    }
}

[IO.Directory]::CreateDirectory($state) | Out-Null
if ((Test-Path -LiteralPath $log) -and (Get-Item -LiteralPath $log).Length -gt 4MB) {
    Move-Item -LiteralPath $log -Destination "$log.previous" -Force
}
Record "`n$([datetimeoffset]::Now.ToString('o')) Started $kind pricing refresh (preview=$Preview)"
try {
    try { $locked = $mutex.WaitOne([timespan]::FromMinutes(105)) }
    catch [Threading.AbandonedMutexException] { $locked = $true }
    if (!$locked) { throw 'Another pricing workflow did not release the publication lock' }
    Assert-ScheduledPricingWindow
    $workflowStarted = [datetimeoffset]::UtcNow
    Write-WorkforceReceipt 'running' "The $kind workflow is running."
    if ($Retailer) {
        $retailerArgs = @('-NoProfile','-ExecutionPolicy','Bypass','-File',(Join-Path $builder 'scripts\run-retailer-price-feeds.ps1'),
            '-Directory',$destination,'-MaxMinutes',$MaxRetailerMinutes)
        if ($Preview) { $retailerArgs += '-DryRun' }
        $builderReport = $null
        & $powershell @retailerArgs | ForEach-Object {
            Record $_
            if ($_ -match '^\{"matched":') { $builderReport = $_ | ConvertFrom-Json }
        }
        if ($LASTEXITCODE -ne 0) { throw 'The retailer collector or Builder price-update tool did not complete' }
        if (!$Preview) {
            $coverage = Get-Content -Raw -LiteralPath (Join-Path $destination 'retailer-price-feed-manifest.json') | ConvertFrom-Json
            $stages.feeds = $coverage.files
            $stages.liveRequests = $coverage.requests_this_run
            $stages.builder = $builderReport
            $partial = !$coverage.complete -or !$builderReport -or $builderReport.verified -eq 0 -or
                @($coverage.files.PSObject.Properties.Value | Where-Object observed_in_last_24_hours -eq 0).Count -gt 0
            Write-WorkforceReceipt 'running' 'Retailer evidence collected. Checking Builder and Shopify catalogue prices.'
        }
    } else {
    if (!$Preview) {
        $started = [datetimeoffset]::UtcNow
        & $powershell -NoProfile -ExecutionPolicy Bypass -File (Join-Path $PSScriptRoot 'sync-supplier-feed-files.ps1') |
            ForEach-Object { Record $_ }
        if ($LASTEXITCODE -ne 0) { $failed = $true }
    }
    $manifest = Get-Content -LiteralPath (Join-Path $state 'latest.json') -Raw | ConvertFrom-Json
    if (!$Preview -and [datetimeoffset]$manifest.checkedAt -lt $started) { throw 'Feed capture did not produce a report for this run' }
    $stages.feeds = @{}
    $stages.feedEvidence = @{}
    foreach ($supplier in 'fivetech','caseking','westcoast') {
        $stages.feeds[$supplier] = $manifest.results.$supplier.status
    }
    & $docker exec aigen_app mkdir -m 700 $containerDir
    if ($LASTEXITCODE -ne 0) { throw 'Could not create the Builder import directory' }
    foreach ($supplier in 'fivetech','caseking','westcoast') {
        if ($manifest.results.$supplier.status -eq 'error') { $partial = $true }
        $feed = $manifest.files.$supplier
        if (!$feed) { Record "Skipped ${supplier}: no verified file"; $partial = $true; continue }
        $issued = [datetimeoffset]$feed.sourceDate
        $age = ([datetimeoffset]::UtcNow - $issued).TotalDays
        $days = if ($supplier -eq 'fivetech') { 7 } else { 2 }
        if ($age -lt 0 -or $age -gt $days) {
            Record "Skipped ${supplier}: source date outside the freshness window"
            $stages.feeds[$supplier] = 'stale'
            $partial = $true
            continue
        }
        $source = Join-Path $destination $feed.filename
        if (!(Test-Path -LiteralPath $source -PathType Leaf) -or
            (Get-FileHash -LiteralPath $source -Algorithm SHA256).Hash -ne $feed.sha256) {
            Record "Skipped ${supplier}: staged file is missing or differs from its verified checksum"
            $failed = $true
            continue
        }
        $target = "$containerDir/$($feed.filename)"
        & $docker cp $source "aigen_app:$target"
        if ($LASTEXITCODE -ne 0) { throw "Could not stage $supplier for the Builder" }
        $actual = & $docker exec aigen_app sha256sum $target
        if ($LASTEXITCODE -ne 0 -or ($actual -split '\s+')[0] -ne $feed.sha256) { throw "Builder staging checksum changed for $supplier" }
        & $docker exec --env TZ=UTC aigen_app touch -t $issued.UtcDateTime.ToString('yyyyMMddHHmm.ss') $target
        if ($LASTEXITCODE -ne 0) { throw "Could not preserve the $supplier source date" }
        $eligible[$supplier] = $source
        $stages.feedEvidence[$supplier] = @{
            sourceDate = $issued.ToString('o'); sha256 = $feed.sha256
            filename = $feed.filename; checksumVerified = $true
        }
    }
    if ($eligible.Count -eq 0) { throw 'No current, verified supplier files are available to refresh Builder prices' }
    Assert-ScheduledPricingWindow
    $import = @('exec','-w','/products/pc-builder','aigen_app','php','artisan','prices:ingest-suppliers',
        '--env=production.neon',"--directory=$containerDir",'--available')
    if (!$Preview) { $import += @('--write','--database') }
    & $docker @import | ForEach-Object { Record $_ }
    if ($LASTEXITCODE -ne 0) { throw 'PC Builder supplier price import failed' }
    $stages.builder = if ($Preview) { 'previewed' } else { 'verified' }
    Write-WorkforceReceipt 'running' 'Builder supplier snapshot verified. Checking Shopify catalogue prices.'
    }

    Assert-ScheduledPricingWindow
    $shopify = @((Join-Path $store 'sync_live_prices.py'),'--prices-only')
    if (!$Preview) { $shopify += '--apply' }
    & $python @shopify | ForEach-Object { Record $_ }
    $shopifyExit = $LASTEXITCODE
    $shopifyReport = Get-Content -Raw -LiteralPath (Join-Path $store 'live-pricing-sync-latest.json') | ConvertFrom-Json
    if ([datetimeoffset]$shopifyReport.checkedAt -ge $workflowStarted) {
        $stages.shopify = @{
            verified = @($shopifyReport.systems | Where-Object verified).Count
            changed = @($shopifyReport.systems | Where-Object { $_.verified -and [decimal]$_.price -ne [decimal]$_.oldPrice }).Count
            held = @($shopifyReport.systems | Where-Object error).Count
        }
    }
    if ($shopifyExit -ne 0) { Record 'Shopify systems refresh reported rows requiring review or a connection error'; $failed = $true }

    if (!$Preview) {
        if (!$Retailer -and $eligible.ContainsKey('fivetech')) {
            Assert-ScheduledPricingWindow
            & $python (Join-Path $store 'sync_supplier_laptops.py') --apply --feed-csv $eligible.fivetech `
                --sha256 $manifest.files.fivetech.sha256 --source-date $manifest.files.fivetech.sourceDate |
                ForEach-Object { Record $_ }
            if ($LASTEXITCODE -ne 0) { Record 'Shopify Fivetech laptop refresh failed'; $failed = $true }
        } elseif (!$Retailer) {
            Record 'Shopify Fivetech laptop refresh skipped because no current verified FiveTech file is available'
        }
        Assert-ScheduledPricingWindow
        @'
import { refreshCatalogueKnowledge } from './src/lib/catalogueKnowledge.js';
try {
  const { ok, summary, errors, error } = await refreshCatalogueKnowledge();
  console.log(JSON.stringify({ ok, summary, errors, error }));
  process.exitCode = ok && !errors?.length ? 0 : 1;
} catch (error) {
  console.log(JSON.stringify({ ok: false, error: error.name }));
  process.exitCode = 1;
}
'@ | & $docker exec -i -w /app aigen_app node --disable-warning=MODULE_TYPELESS_PACKAGE_JSON --input-type=module |
            ForEach-Object { Record $_ }
        $stages.aigenCatalogue = if ($LASTEXITCODE -eq 0) { 'verified' } else { 'error' }
        if ($LASTEXITCODE -ne 0) { Record 'Aigen catalogue knowledge refresh reported an error'; $failed = $true }
    }
} catch {
    Record $_.Exception.Message
    $failed = $true
} finally {
    try {
        if (!$Retailer) {
            & $docker exec aigen_app sh -c 'case "$1" in /tmp/aigen-pricing-*) rm -rf -- "$1";; esac' -- $containerDir 2>$null | Out-Null
        }
        $result = if ($failed) { 'failed' } elseif ($partial) { 'partial' } else { 'complete' }
        $note = if ($failed) { 'A pricing stage reported an error. See the Windows task log.' }
            elseif ($partial) { 'The run recorded limited source coverage.' }
            else { 'Feeds, Builder pricing, Shopify and Aigen catalogue checks completed.' }
        if ($stages.shopify) {
            $note += " Shopify verified $($stages.shopify.verified) systems, changed $($stages.shopify.changed) prices and held $($stages.shopify.held) for review."
        }
        if ($Retailer -and $stages.feeds) {
            $empty = @($stages.feeds.PSObject.Properties | Where-Object { $_.Value.observed_in_last_24_hours -eq 0 } | ForEach-Object Name)
            if ($empty.Count) { $note += " No recent rows for $($empty -join ', ')." }
        } elseif ($stages.feeds.fivetech -eq 'stale') {
            $note += ' The last FiveTech feed was stale.'
        } elseif ($stages.feeds.caseking -eq 'stale') {
            $note += ' The last Caseking feed was stale.'
        }
        Write-WorkforceReceipt $result $note
        Record "$([datetimeoffset]::Now.ToString('o')) Finished $kind pricing refresh (errors=$failed)"
    } finally {
        if ($locked) { $mutex.ReleaseMutex() }
        $mutex.Dispose()
    }
}
if ($failed) { exit 1 }
