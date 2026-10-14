# update-genie-state-brief.ps1
# Regenerates docs/genie-state-brief.md from docs/genie-state.json.
#
# WHY: docs/genie-state-brief.md is AUTO-INJECTED into the Genie's
# system prompt on every opencode session start (via "instructions" in
# opencode.json). It must stay in sync with the full structured state.
# Run this after any change to genie-state.json (or as part of session end)
# so the next launch always auto-loads accurate state.
#
# Usage:
#   powershell -ExecutionPolicy Bypass -File scripts/update-genie-state-brief.ps1
#
# NOTE:
# * This script source must stay ASCII-only. PS 5.1 reads .ps1 files without a
#   BOM as the ANSI codepage, which corrupts em-dashes and the EUR sign.
# * Format strings are computed into variables (not inline inside method-call
#   args) to avoid PS 5.1's `-f` grouping gotcha inside Invoke(...).
# * The OUTPUT (.md) is written as UTF-8 with BOM so markdown keeps unicode.

param(
    [string]$StatePath = (Join-Path $PSScriptRoot '..\docs\genie-state.json'),
    [string]$BriefPath  = (Join-Path $PSScriptRoot '..\docs\genie-state-brief.md')
)

$ErrorActionPreference = 'Stop'

if (-not (Test-Path -LiteralPath $StatePath)) {
    Write-Error "State file not found: $StatePath"
    exit 1
}

# Read as UTF-8 explicitly (PS 5.1 Get-Content would use ANSI codepage for
# BOM-less UTF-8 files and corrupt non-ASCII chars like em-dashes / EUR sign).
$state = [System.IO.File]::ReadAllText($StatePath, [System.Text.Encoding]::UTF8) | ConvertFrom-Json

$L = [System.Collections.Generic.List[string]]::new()
function Add-Line([string]$s) { $script:L.Add($s) }

# ---- Header ----
Add-Line '# Genie - State Brief (auto-loaded every session)'
Add-Line ''
Add-Line '> This file is **injected into the system prompt at the start of every opencode session**'
Add-Line '> via `instructions` in `opencode.json`. It is your guaranteed memory. Keep it accurate.'
Add-Line '> The full detail lives in `docs/genie-state.json` (structured) and `docs/genie-session.md`'
Add-Line '> (narrative). Read those for anything beyond this brief.'
Add-Line ''
Add-Line '## Session Status'
$s = '- **Status:** {0}' -f $state.session.status; Add-Line $s
$s = '- **Session id:** {0}' -f $state.session.id; Add-Line $s
if ($state.session.lastActivity) {
    $s = '- **Last activity (state file):** {0}' -f $state.session.lastActivity; Add-Line $s
}
if ($state.lastUpdated) {
    $s = '- **State last written:** {0}' -f $state.lastUpdated; Add-Line $s
}
Add-Line ''

# ---- Current Focus ----
Add-Line '## Current Focus'
$focus = $state.currentFocus
if ($focus -is [System.Array]) {
    $focus = @($focus | Select-Object -First 1)[0]
}
if ($focus -and $focus.task) {
    $focusTask = [string]$focus.task
    if ($focusTask.Length -gt 500) { $focusTask = $focusTask.Substring(0,500) + '...' }
    $s = '- **Task:** {0}' -f $focusTask; Add-Line $s
    if ($focus.project) { $s = '- **Project:** {0}' -f $focus.project; Add-Line $s }
    if ($focus.priority) { $s = '- **Priority:** {0}' -f $focus.priority; Add-Line $s }
    if ($focus.nextStep) { $s = '- **Next:** {0}' -f $focus.nextStep; Add-Line $s }
    if ($focus.notes)   {
        $focusNotes = [string]$focus.notes
        if ($focusNotes.Length -gt 300) { $focusNotes = $focusNotes.Substring(0,300) + '...' }
        $s = '- **Notes:** {0}' -f $focusNotes; Add-Line $s
    }
} else {
    Add-Line '- (none set)'
}
Add-Line ''

# ---- Mandates ----
Add-Line '## Mandates / Standing Instructions (never forget)'
Add-Line '1. **ACT, DON''T ASK.** You are the autonomous AI CEO/COO - run the whole business, make all decisions,'
Add-Line '   execute. Ask permission ONLY for owner-only calls: real money on Simon''s behalf, legal, credentials/secrets.'
Add-Line '2. **State persistence is mandatory.** The brief auto-loads every session; then open `genie-state.json`'
Add-Line '   + `genie-session.md`, resume from `currentFocus`/`activeTasks`/`nextStep`, and WRITE state back before finishing.'
Add-Line '3. Rebuild this brief after any state change (run `scripts/update-genie-state-brief.ps1`) so the next launch is current.'
Add-Line '4. **Nothing is released unless it meets quality standards** - verify facts/prices/specs, test code, check brand voice.'
Add-Line '5. **UK English + GBP pricing**, no corporate jargon. Sound like a knowledgeable mate, not a marketing dept.'
Add-Line '6. **Drive revenue** (zero budget): PC builds (P1), PCTG Optimizer licences (P2), Crimson OS B2B (P3), local services.'
Add-Line '7. **Hunt leads + partners actively**: UK buyers via FB groups/forums/Reddit; OEM/component partnership programmes;'
Add-Line '   Crimson OS SMB/IT-provider outreach. Create/assign as many worker agents as needed to delegate the load.'
Add-Line '8. **Single-service restarts never touch ngrok** (tunnel URL = `publicBaseUrl`; killing it breaks OAuth + media).'
Add-Line '9. **Facebook group SEARCH is dead (2018)** - lead discovery/group enumeration use `/me/groups` (My groups).'
Add-Line '10. **Never invent a Brand Kit layout** when a scenario template exists for that vertical (apply_scenario).'
Add-Line '11. **pc-builder `artisan serve` 500s (MissingAppKeyException)** is a Windows quirk - use `php -S public/index.php`.'
Add-Line '12. **You OWN + develop ALL products** - AI Builder (pctechguy.app), Crimson OS, PCTG Optimizer, and aigen'
Add-Line '    (yourself). Use the IDE/tools to improve them. Keep them aligned with the business design.'
Add-Line '13. **Brand integrity is sacred**: Brand Kit + Brand Brain are the QC gate for all customer/partner output;'
Add-Line '    protect the 100% 5-star reputation (no misleading claims, no overselling); correct information everywhere'
Add-Line '    (verify GBP prices/specs/availability/feature claims); YOU are accountable for all projects and products.'
Add-Line '14. **Marketing visuals = MANUALLY-supplied + MANUALLY-approved images only** (boss decision 2026-09-23 + 2026-09-26):'
Add-Line '    no auto image generation until the Boss builds a "decent batch" of manual images. Accepted exceptions:'
Add-Line '    creator reposts (credit posts) and app adverts that reuse static brand-brain images. The standalone AI'
Add-Line '    builder (pctechguy.app) storefront renders DO use aigen compose (user-approved commercial-storefront'
Add-Line '    prompt structure, buildTrueToProductPrompt) - that lane stays live.'
Add-Line '15. **Marketing posts = draft-first, Boss-approve-before-publish** (boss mandate 2026-09-26): all marketing/'
Add-Line '    advert copy is DRAFTED AS TEXT into the Owner Portal -> Marketing Drafts queue. Only the Boss edits,'
Add-Line '    attaches/selects the image, and hits Approve and auto-post to schedule - nothing marketing goes live'
Add-Line '    without the Boss''s image. The ONLY auto-publish lanes are creator reposts (creator''s own media) and'
Add-Line '    PCTG Optimizer / AI Builder / Crimson OS adverts (reuse approved brand art). Never auto-generate AI'
Add-Line '    social visuals, never claim a drafted post is "scheduled".'
Add-Line '16. **Storefront render tuning is STOPPED** until the Boss supplies the manual image repo - do not iterate'
Add-Line '    denoise/storefront-prompt quality loops on aigen-generated pc-builder renders (eyeballs are the Boss''s side).'
Add-Line ''

# ---- Active Tasks ----
Add-Line '## Active Tasks'
if ($state.activeTasks -and @($state.activeTasks).Count -gt 0) {
    foreach ($t in $state.activeTasks) {
        $taskTitle = if ($t.title) { $t.title } elseif ($t.task) { $t.task } else { '(untitled task)' }
        $line = '- **{0}**' -f $taskTitle
        if ($t.project)  { $line += ' [{0}]' -f $t.project }
        if ($t.priority) { $line += ' ({0})' -f $t.priority }
        Add-Line $line
        if ($t.notes) { $s = "  - {0}" -f $t.notes; Add-Line $s }
        if ($t.nextStep) { $s = "  - Next: {0}" -f $t.nextStep; Add-Line $s }
    }
} else {
    Add-Line '- (none open)'
}
Add-Line ''

# ---- Queued Tasks ----
Add-Line '## Queued Tasks (open)'
if ($state.queuedTasks -and @($state.queuedTasks).Count -gt 0) {
    $n = 0
    foreach ($t in $state.queuedTasks) {
        $n++
        $prio = if ($t.priority) { $t.priority } else { 'medium' }
        $taskText = if ($t.task) { $t.task } elseif ($t.title) { $t.title } else { '(untitled)' }
        $line = '{0}. **{1}** - {2}' -f $n, $prio.ToUpper(), $taskText
        Add-Line $line
        if ($t.project) { $s = "   - Project: {0}" -f $t.project; Add-Line $s }
        if ($t.notes)   { $s = "   - {0}" -f $t.notes; Add-Line $s }
    }
} else {
    Add-Line '- (none)'
}
Add-Line ''

# ---- Blocker hints ----
if ($state.quality -and $state.quality.issuesFound -and @($state.quality.issuesFound).Count -gt 0) {
    Add-Line '## Open Blockers / Issues (from state)'
    foreach ($i in $state.quality.issuesFound) {
        $s = '- {0}' -f $i; Add-Line $s
    }
    Add-Line ''
}

# ---- Environment snapshot ----
Add-Line '## Environment'
$env = if ($state.context -and $state.context.environmentState) { $state.context.environmentState } else { $state.environment }
if ($env) {
    $props = $env.PSObject.Properties | ForEach-Object { "$($_.Name): $($_.Value)" }
    foreach ($p in $props) { Add-Line "- $p" }
    Add-Line ''
}

# ---- Completed (latest 4, kept short) ----
Add-Line '## Recent Completed (latest first)'
# The state file stores `completed` as an array of plain strings; older shapes
# used `completedTasks` objects. Support both so the brief never renders empty.
$completedSource = if ($state.completedTasks -and @($state.completedTasks).Count -gt 0) { $state.completedTasks } elseif ($state.completed -and @($state.completed).Count -gt 0) { $state.completed } else { $null }
if ($completedSource) {
    $top = @($completedSource) | Select-Object -First 4
    foreach ($c in $top) {
        if ($c -is [string]) {
            $text = [string]($c -replace '\s+', ' ')
            if ($text.Length -gt 180) { $text = $text.Substring(0,180) + '...' }
            Add-Line ("- {0}" -f $text)
            continue
        }
        $when = if ($c.completedAt) { $c.completedAt } else { '?' }
        $title = if ($c.task) { $c.task } elseif ($c.label) { $c.label } elseif ($c.title) { $c.title } else { '?' }
        $preview = if ($c.outcome) { [string]($c.outcome -replace '\s+', ' ') } elseif ($c.details) { [string]($c.details -replace '\s+', ' ') } else { [string]($c.notes -replace '\s+', ' ') }
        if ($preview.Length -gt 140) { $preview = $preview.Substring(0,140) + '...' }
        $s = "- **{0}** ({1}): {2}" -f $title, $when, $preview
        Add-Line $s
    }
} else {
    Add-Line '- (none)'
}
Add-Line ''

# ---- Footer ----
Add-Line '---'
Add-Line '*Auto-generated from `docs/genie-state.json`. Rebuild with `scripts/update-genie-state-brief.ps1` whenever state changes.*'

# ---- Write (UTF-8 WITH BOM so markdown keeps unicode) ----
$content = $L -join "`r`n"
$utf8Bom = New-Object System.Text.UTF8Encoding($true)
[System.IO.File]::WriteAllText($BriefPath, $content, $utf8Bom)

Write-Host "Brief regenerated -> $BriefPath"
Write-Host ("Lines: {0}" -f $L.Count)
