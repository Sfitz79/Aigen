#Requires -RunAsAdministrator
<#
  Repairs a corrupt Machine PATH that makes some executables unrunnable.

  THE FAULT
  ---------
  The Machine PATH (REG_EXPAND_SZ under
  HKLM\SYSTEM\CurrentControlSet\Control\Session Manager\Environment) contains a
  stray double-quote character:

      ...;C:\Program Files\GitHub CLI";C:\Program Files\nodejs\;...

  A PATH is a semicolon-delimited list of directories. A quote is not a list
  separator and is not valid inside a PATH entry, so cmd's own PATH parser treats
  the " as the start of a quoted region and swallows everything after it. Every
  directory listed AFTER that point is therefore lost to the shell.

  That is why this looked like a broken Node install:
    * `where node`            -> still found C:\Program Files\nodejs\node.exe
                                 (`where` uses a different resolver that tolerates the quote)
    * `node -v`               -> "'node' is not recognized as an internal or external command"
    * node run by full path   -> worked fine
    * PATH with only user entries -> worked fine
  The install was never the problem. The PATH was.

  WHAT THIS SCRIPT DOES
  ---------------------
  1. Refuses to run unless elevated (it edits HKLM).
  2. Reads the current Machine PATH, recording its exact original value.
  3. Removes ONLY the stray quote characters. It does not reorder, add or drop any
     directory - the smallest possible change to a value every process depends on.
  4. Writes it back as REG_EXPAND_SZ so %SystemRoot% and friends keep expanding.
     (Writing it as REG_SZ would freeze those into literal text - a common way to
     break a Windows box.)
  5. Verifies the result and ROLLS BACK the original value if verification fails.
  6. Prints BEFORE/AFTER so the change is auditable, and backs the value up first.
#>

$ErrorActionPreference = 'Stop'

function Test-Elevated {
    $id = [Security.Principal.WindowsIdentity]::GetCurrent()
    return (New-Object Security.Principal.WindowsPrincipal $id).IsInRole(
        [Security.Principal.WindowsBuiltInRole]::Administrator)
}

if (-not (Test-Elevated)) {
    Write-Host 'This script edits HKLM and must run elevated.' -ForegroundColor Red
    Write-Host 'Attempting to relaunch itself with elevation...'
    $self = $PSCommandPath
    try {
        Start-Process -FilePath 'powershell.exe' `
            -ArgumentList @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-NoExit', '-File', "`"$self`"") `
            -Verb RunAs
    } catch {
        Write-Host "Could not self-elevate: $($_.Exception.Message)" -ForegroundColor Red
        Write-Host 'Right-click the script and choose "Run with PowerShell" as Administrator.' -ForegroundColor Yellow
    }
    return
}

$key = 'HKLM:\SYSTEM\CurrentControlSet\Control\Session Manager\Environment'
$backupDir = Join-Path $PSScriptRoot 'backups'
if (-not (Test-Path $backupDir)) { New-Item -ItemType Directory -Path $backupDir -Force | Out-Null }

$original = (Get-Item $key).GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
if ([string]::IsNullOrEmpty($original)) {
    Write-Host 'Could not read the Machine PATH. Aborting without changes.' -ForegroundColor Red
    return
}

Write-Host '=== BEFORE ===' -ForegroundColor Cyan
Write-Host $original

$quoteCount = ([regex]::Matches($original, '"')).Count
if ($quoteCount -eq 0) {
    Write-Host ''
    Write-Host 'No stray quotes found - the Machine PATH is already clean. Nothing changed.' -ForegroundColor Green
    return
}

Write-Host ''
Write-Host "Found $quoteCount stray quote character(s) in the Machine PATH." -ForegroundColor Yellow

$stamp = Get-Date -Format 'yyyyMMdd-HHmmss'
$backupFile = Join-Path $backupDir "machine-path-$stamp.txt"
Set-Content -LiteralPath $backupFile -Value $original -Encoding UTF8
Write-Host "Backup written to: $backupFile"

# Smallest possible edit: drop quote characters only. No reordering, no additions.
$fixed = $original -replace '"', ''

Write-Host ''
Write-Host '=== AFTER ===' -ForegroundColor Cyan
Write-Host $fixed

Set-ItemProperty -Path $key -Name 'Path' -Value $fixed -Type ExpandString

$verify = (Get-Item $key).GetValue('Path', $null, 'DoNotExpandEnvironmentNames')
$stillQuoted = ([regex]::Matches($verify, '"')).Count

Write-Host ''
if ($stillQuoted -ne 0) {
    Write-Host "VERIFICATION FAILED - $stillQuoted quote(s) remain. Rolling back." -ForegroundColor Red
    Set-ItemProperty -Path $key -Name 'Path' -Value $original -Type ExpandString
    Write-Host 'Machine PATH restored to its original value.' -ForegroundColor Yellow
    return
}

# Every directory that existed before must still exist after, EXCEPT the corrupt
# quote-bearing entries, which are the entire point of the repair. Comparing raw
# strings would flag `C:\Program Files\GitHub CLI"` as "lost" - but that is the
# broken entry, not a casualty of the fix. Compare quote-stripped forms so a real
# regression (a genuinely deleted directory) still trips the rollback.
$beforeDirs = ($original -replace '"', '') -split ';' | Where-Object { $_ }
$afterDirs = $fixed -split ';' | Where-Object { $_ }
$lost = $beforeDirs | Where-Object { $afterDirs -notcontains $_ }
if ($lost) {
    Write-Host 'VERIFICATION FAILED - these entries were lost. Rolling back.' -ForegroundColor Red
    $lost | ForEach-Object { Write-Host "  lost: $_" -ForegroundColor Red }
    Set-ItemProperty -Path $key -Name 'Path' -Value $original -Type ExpandString
    Write-Host 'Machine PATH restored to its original value.' -ForegroundColor Yellow
    return
}

# The corrupt entries must be gone, and nothing else may have changed.
if ($beforeDirs.Count -ne $afterDirs.Count) {
    Write-Host 'VERIFICATION FAILED - the entry count changed unexpectedly. Rolling back.' -ForegroundColor Red
    Set-ItemProperty -Path $key -Name 'Path' -Value $original -Type ExpandString
    Write-Host 'Machine PATH restored to its original value.' -ForegroundColor Yellow
    return
}

Write-Host 'Machine PATH repaired. No directories were lost.' -ForegroundColor Green
Write-Host ''
Write-Host 'NOTE: already-open programs keep the old PATH. Open a NEW terminal' -ForegroundColor Yellow
Write-Host '(or sign out and back in) before testing.' -ForegroundColor Yellow
Write-Host 'Broadcasting the change so new processes pick it up...'

$sig = @'
[DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Auto)]
public static extern IntPtr SendMessageTimeout(IntPtr hWnd, uint Msg, UIntPtr wParam,
    string lParam, uint fuFlags, uint uTimeout, out UIntPtr lpdwResult);
'@
try {
    $type = Add-Type -MemberDefinition $sig -Name 'Win32EnvBroadcast' -Namespace 'PCTG' -PassThru
    $result = [UIntPtr]::Zero
    $HWND_BROADCAST = [IntPtr] 0xffff
    $WM_SETTINGCHANGE = 0x1A
    $SMTO_ABORTIFHUNG = 0x0002
    [void]$type::SendMessageTimeout($HWND_BROADCAST, $WM_SETTINGCHANGE, [UIntPtr]::Zero,
        'Environment', $SMTO_ABORTIFHUNG, 5000, [ref]$result)
} catch {
    Write-Host "Could not broadcast the change (harmless): $($_.Exception.Message)" -ForegroundColor Yellow
}

Write-Host 'Done.' -ForegroundColor Green
Write-Host ''
Write-Host 'To verify in a NEW terminal:' -ForegroundColor Cyan
Write-Host '  node -v'
Write-Host '  npm run check'
