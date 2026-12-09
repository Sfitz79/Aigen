[CmdletBinding()]
param(
    [string]$Destination = 'C:\Users\simon\WebstormProjects\pc-builder\Price Feeds',
    [string]$SettingsPath,
    [string]$CasekingSeedFile,
    [string]$Python = 'C:\Program Files\Python311\python.exe',
    [switch]$Preview
)

$ErrorActionPreference = 'Stop'
if (!$SettingsPath) { $SettingsPath = Join-Path $PSScriptRoot '..\.local\supplier-feed-intake\settings.json' }
$stateDirectory = Split-Path ([IO.Path]::GetFullPath($SettingsPath))
$manifestPath = Join-Path $stateDirectory 'latest.json'
$settings = if (Test-Path -LiteralPath $SettingsPath) {
    Get-Content -Raw -LiteralPath $SettingsPath | ConvertFrom-Json
} else { [pscustomobject]@{} }
$previous = if (Test-Path -LiteralPath $manifestPath) {
    Get-Content -Raw -LiteralPath $manifestPath | ConvertFrom-Json
} else { [pscustomobject]@{} }
$results = [ordered]@{}
$staging = Join-Path ([IO.Path]::GetTempPath()) ("aigen-supplier-feeds-" + [guid]::NewGuid())
$containerStage = '/tmp/' + (Split-Path -Leaf $staging)
$container = 'aigen_app'

function Publish-Feed($Supplier, $File, $Filename, $SourceDate, $Source, $ExpectedHash) {
    $hash = (Get-FileHash -LiteralPath $File -Algorithm SHA256).Hash.ToLowerInvariant()
    if ($ExpectedHash -and $hash -ne $ExpectedHash) { throw 'Staged file checksum changed' }
    $target = Join-Path $Destination $Filename
    $prior = $previous.files.$Supplier
    $previousFileExists = Test-Path -LiteralPath $target -PathType Leaf
    if ($previousFileExists -and $prior -and [datetimeoffset]$prior.sourceDate -gt $SourceDate) {
        return @{ status = 'older-source-ignored'; file = $prior }
    }
    $same = $previousFileExists -and (Get-FileHash -LiteralPath $target -Algorithm SHA256).Hash -eq $hash
    if ($same -and (!$prior -or $prior.sha256 -ne $hash)) {
        return @{ status = 'identical-existing-file'; file = @{ filename = $Filename; sha256 = $hash;
            sourceDate = $SourceDate.ToString('o'); source = $Source; bytes = (Get-Item -LiteralPath $File).Length } }
    }
    if ($same) { return @{ status = 'unchanged'; file = $prior } }
    $info = @{ filename = $Filename; sha256 = $hash; sourceDate = $SourceDate.ToString('o');
        source = $Source; bytes = (Get-Item -LiteralPath $File).Length }
    if ($Preview) { return @{ status = 'would-publish'; file = $info } }
    [IO.Directory]::CreateDirectory($Destination) | Out-Null
    $tmp = "$target.$([guid]::NewGuid()).tmp"
    try {
        [IO.File]::Copy($File, $tmp)
        if ((Get-FileHash -LiteralPath $tmp -Algorithm SHA256).Hash -ne $hash) { throw 'Copy checksum changed' }
        [IO.File]::SetLastWriteTimeUtc($tmp, $SourceDate.UtcDateTime)
        if ($previousFileExists) {
            [IO.File]::Replace($tmp, $target, "$target.bak")
        } else {
            [IO.File]::Move($tmp, $target)
        }
        [IO.File]::SetLastWriteTimeUtc($target, $SourceDate.UtcDateTime)
    } finally {
        if ([IO.File]::Exists($tmp)) { [IO.File]::Delete($tmp) }
    }
    return @{ status = 'published'; file = $info }
}

try {
    [IO.Directory]::CreateDirectory($staging) | Out-Null
    try {
        docker exec $container mkdir -m 700 $containerStage
        if ($LASTEXITCODE -ne 0) { throw 'Aigen container is unavailable' }
        $rootPath = '-'
        if ($settings.imapRootSha256) {
            $sha = [Security.Cryptography.SHA256]::Create()
            try {
                $root = Get-ChildItem Cert:/LocalMachine/Root | Where-Object {
                    [BitConverter]::ToString($sha.ComputeHash($_.RawData)).Replace('-', '') -eq $settings.imapRootSha256
                } | Select-Object -First 1
            } finally { $sha.Dispose() }
            if (!$root) { throw 'Configured IMAP certificate authority is missing from the Windows trust store' }
            $pem = Join-Path $staging 'imap-ca.pem'
            $encoded = [Convert]::ToBase64String($root.RawData, [Base64FormattingOptions]::InsertLineBreaks)
            [IO.File]::WriteAllText($pem, "-----BEGIN CERTIFICATE-----`n$encoded`n-----END CERTIFICATE-----`n")
            $rootPath = "$containerStage/imap-ca.pem"
            docker cp $pem "${container}:$rootPath"
            if ($LASTEXITCODE -ne 0) { throw 'Could not stage the IMAP certificate authority' }
        }
        $mailReader = Join-Path $PSScriptRoot 'read-supplier-feed-mail.mjs'
        $reader = Get-Content -Raw -LiteralPath $mailReader
        $reply = $reader | docker exec -i -w /app $container node --input-type=module - $containerStage $rootPath ([string]$settings.fivetechSender)
        if ($LASTEXITCODE -ne 0) { throw 'Aigen IMAP reader exited unsuccessfully' }
        $mail = $reply | ConvertFrom-Json
        if ($mail.mailbox) { $results.mailbox = $mail.mailbox }
        foreach ($supplier in 'westcoast', 'fivetech') {
            $feed = $mail.$supplier
            if ($null -eq $feed) { continue }
            try {
                if ($feed.status -ne 'ready') { $results[$supplier] = $feed; continue }
                $tempFile = Join-Path $staging $feed.stagedName
                docker cp "${container}:$containerStage/$($feed.stagedName)" $tempFile
                if ($LASTEXITCODE -ne 0) { throw 'Could not copy the verified feed out of Aigen' }
                $sourceHash = $feed.sha256
                if ($feed.stagedName -eq 'fivetech.xlsx') {
                    if ((Get-FileHash -LiteralPath $tempFile -Algorithm SHA256).Hash -ne $sourceHash) { throw 'Workbook checksum changed' }
                    $converted = Join-Path $staging $feed.filename
                    & $Python (Join-Path $PSScriptRoot 'convert-fivetech-workbook.py') $tempFile $converted
                    if ($LASTEXITCODE -ne 0) { throw 'FiveTech workbook conversion failed' }
                    $tempFile = $converted
                    $sourceHash = $null
                }
                $results[$supplier] = Publish-Feed $supplier $tempFile $feed.filename ([datetimeoffset]$feed.sourceDate) "supplier email ($($feed.originalFilename))" $sourceHash
            } catch { $results[$supplier] = @{ status = 'error'; error = $_.Exception.Message } }
        }
    } catch { $results.mailbox = @{ status = 'error'; error = $_.Exception.Message } }

    try {
        $caseking = if ($CasekingSeedFile) { $CasekingSeedFile }
            elseif ($settings.casekingSyncFolder) { Join-Path $settings.casekingSyncFolder 'b2b_ftp_price3_new.csv' }
        if (!$caseking) {
            $results.caseking = @{ status = 'sharefile-access-unconfigured' }
        } elseif (!(Test-Path -LiteralPath $caseking -PathType Leaf)) {
            $results.caseking = @{ status = 'source-file-missing' }
        } else {
            $source = Get-Item -LiteralPath $caseking
            $sourceDate = [datetimeoffset]$source.LastWriteTimeUtc
            if ($sourceDate -lt [datetimeoffset]::UtcNow.AddDays(-2) -or $sourceDate -gt [datetimeoffset]::UtcNow.AddMinutes(5)) {
                throw 'Caseking source file timestamp is outside the two-day freshness window'
            }
            if ($source.Length -gt 100MB) { throw 'Caseking source file exceeds the size limit' }
            $copy = Join-Path $staging 'caseking.csv'
            $copied = $false
            for ($attempt = 1; $attempt -le 4; $attempt++) {
                try {
                    [IO.File]::Copy($source.FullName, $copy, $true)
                    $copied = $true
                    break
                } catch {
                    if ($attempt -eq 4) { throw }
                    Start-Sleep -Seconds (3 * $attempt)
                }
            }
            if (-not $copied) { throw 'Could not copy the Caseking source file' }
            $source.Refresh()
            if ($source.LastWriteTimeUtc -ne $sourceDate.UtcDateTime -or
                $source.Length -ne (Get-Item -LiteralPath $copy).Length) { throw 'Caseking source changed during the copy' }
            $sample = @(Get-Content -LiteralPath $copy -TotalCount 2)
            $headers = @($sample[0] -split ',' | ForEach-Object { $_.Trim().Trim('"') })
            foreach ($field in 'Brand','MPN','Reseller Price','Stock','EAN') {
                if ($headers -notcontains $field -or $sample.Count -lt 2) { throw 'Caseking CSV is missing expected columns or data' }
            }
            $basis = if ($CasekingSeedFile) { 'locally downloaded file modification time' } else { 'ShareFile synced file modification time' }
            $results.caseking = Publish-Feed 'caseking' $copy 'b2b_ftp_price3_new.csv' $sourceDate $basis
        }
    } catch { $results.caseking = @{ status = 'error'; error = $_.Exception.Message } }

    $files = [ordered]@{}
    foreach ($supplier in 'westcoast','fivetech','caseking') {
        if ($results[$supplier].file) { $files[$supplier] = $results[$supplier].file }
        elseif ($previous.files.$supplier) { $files[$supplier] = $previous.files.$supplier }
    }
    $report = [ordered]@{ checkedAt = [datetimeoffset]::UtcNow.ToString('o'); destination = $Destination;
        results = $results; files = $files }
    $json = $report | ConvertTo-Json -Depth 8
    if (!$Preview) {
        [IO.Directory]::CreateDirectory($stateDirectory) | Out-Null
        $tmpManifest = "$manifestPath.tmp"
        [IO.File]::WriteAllText($tmpManifest, $json)
        if ([IO.File]::Exists($manifestPath)) {
            [IO.File]::Replace($tmpManifest, $manifestPath, "$manifestPath.bak")
        } else { [IO.File]::Move($tmpManifest, $manifestPath) }
    }
    $json
    # Caseking is an optional third source: a missing or unreadable ShareFile copy
    # degrades coverage (the refresh reports it as partial), but must not fail the
    # whole run when the email feeds succeeded.
    $critical = @('mailbox', 'westcoast', 'fivetech') | Where-Object {
        $results[$_] -and $results[$_].status -eq 'error'
    }
    if (@($critical).Count) { exit 1 }
} finally {
    docker exec $container sh -c 'case "$1" in /tmp/aigen-supplier-feeds-*) rm -rf -- "$1";; esac' -- $containerStage 2>$null | Out-Null
    if ([IO.Directory]::Exists($staging)) { [IO.Directory]::Delete($staging, $true) }
}
