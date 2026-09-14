# Marketing Genie State Persistence System

## Overview

The Marketing Genie now has a complete state persistence system that ensures it remembers everything across sessions/restarts. When the app/server restarts, the Genie will:

1. **Start with its state brief already injected** — `docs/genie-state-brief.md` is auto-loaded into the system prompt via the `instructions` array in `opencode.json`, so every session begins knowing session status, current focus, queued tasks, blockers, and standing mandates.
2. **Read any needed detail** from `docs/genie-state.json` (structured) and `docs/genie-session.md` (narrative).
3. **Resume seamlessly** from where it left off via `currentFocus` / `activeTasks` / `nextStep`.
4. **Continue work** without losing context or progress.

> **Why the brief exists**: opencode launches every session with a fresh context (no conversation history carries over). The ONLY memory that survives is what is written to disk and auto-injected or re-read. `genie-state-brief.md` guarantees the essentials are always present without blowing the context window with the full ~600 lines of state + session files.

## Files Created

### 0. `docs/genie-state-brief.md`
**Purpose**: The always-injected "memory" — auto-loaded into the system prompt every session via `instructions` in `opencode.json`.

**Contains**: session status, current focus, mandates/standing instructions, active tasks, queued tasks, open blockers, environment snapshot, recent completions.

**Regenerated** from `docs/genie-state.json` by `scripts/update-genie-state-brief.ps1` — run it after any state change so the next launch starts accurate.

### 1. `docs/genie-state.json`
**Purpose**: Structured state tracking (tasks, context, progress)

**Contains**:
- Session information (status, timestamps)
- Current focus (what it's working on now)
- Active tasks (with progress, next steps, context)
- Queued tasks (waiting to start)
- Completed tasks (history)
- Failed tasks (with error details)
- Environment state (server status, ports, etc.)
- Knowledge state (last market check, pending research)
- Agent state (training, performance notes)
- Quality state (audits, pending reviews)

### 2. `docs/genie-state-schema.md`
**Purpose**: Complete documentation for the state system

**Contains**:
- Schema structure and field definitions
- State update protocol
- Recovery protocol
- Best practices
- Integration with other systems
- Troubleshooting guide

### 3. `docs/genie-session.md`
**Purpose**: Detailed session context and human-readable notes

**Contains**:
- Current session summary
- Active context (what's happening now)
- Recent decisions
- Task history
- Important notes (brand guidelines, quality standards)
- Environment state
- Research & knowledge
- Agent status
- Quality control
- Next steps (immediate, short-term, medium-term, long-term)
- Notes for next session

### 4. `docs/genie-state-helpers.md`
**Purpose**: PowerShell commands for state management

**Contains**:
- Reading state commands
- Updating state commands
- Session management commands
- Checklist for session start/during/end
- Troubleshooting guide

### 5. `.opencode/agents/marketing-genie.md`
**Purpose**: Agent instructions with state persistence protocol

**Contains**:
- Core identity and responsibilities
- **State Persistence Protocol** (critical section)
- Quality standards
- Brand voice guidelines
- Key projects
- Agent management
- Self-learning protocol
- Rules and output formats

### 6. `scripts/update-genie-state-brief.ps1`
**Purpose**: Regenerates `docs/genie-state-brief.md` from `docs/genie-state.json`.

**Usage**: `powershell -ExecutionPolicy Bypass -File scripts/update-genie-state-brief.ps1` — run after any state change, or as part of the session-end checklist, so the next session's auto-loaded brief is current.

## How It Works

### On Session Start

```
0. docs/genie-state-brief.md is AUTO-INJECTED (instructions in opencode.json)
1. Open docs/genie-state.json for full detail as needed
2. Open docs/genie-session.md for narrative context
3. Check session.status:
   - "active" → Resume from currentFocus
   - "paused" → Check queuedTasks
   - "completed" → Start fresh or check queuedTasks
4. Validate activeTasks still exist
5. Update session.status to "active"
6. Update session.lastActivity
7. Write state back to file
8. Continue work seamlessly
```

### During Work

```
1. Starting a task → Add to activeTasks, update currentFocus
2. Making progress → Update progress, nextStep, lastProgress
3. Completing a task → Move to completedTasks
4. Encountering error → Log to failedTasks
5. Making decision → Add to genie-session.md
6. Finding information → Add to genie-session.md
7. After any change → rebuild the brief (update-genie-state-brief.ps1)
```

### On Session End

```
1. Update session.status to "paused" or "completed"
2. Update currentFocus with exact resume point
3. Update session.lastActivity
4. Write final state to file
5. Update genie-session.md with context
6. Rebuild the brief (update-genie-state-brief.ps1)
```

## Example Scenario

### Before (Without State Persistence)
```
Server crashes while Genie is working on SEO audit
↓
Genie restarts with no memory of what it was doing
↓
User has to explain everything again
↓
Genie starts from scratch, wasting time
```

### After (With State Persistence)
```
Server crashes while Genie is working on SEO audit
↓
Genie reads genie-state.json on restart
↓
Finds: currentFocus.task = "SEO Audit", progress = "40%"
↓
Resumes from nextStep: "Check meta tags"
↓
User doesn't need to explain anything
↓
Genie continues seamlessly
```

## Key Features

### 1. Granular State Tracking
- Tracks every task with progress, context, and next steps
- Maintains detailed notes in human-readable format
- Preserves environment state (server status, ports, etc.)

### 2. Automatic Recovery
- Detects interrupted sessions on restart
- Validates that tasks are still relevant
- Resumes from exact interruption point

### 3. Context Preservation
- Tracks files accessed, commands run, decisions made
- Maintains research findings and knowledge gaps
- Records agent performance and training needs

### 4. Quality Assurance
- Tracks pending reviews and issues found
- Maintains audit history
- Ensures nothing is released without approval

### 5. Knowledge Management
- Tracks last market check, competitor analysis, pricing update
- Maintains pending research queue
- Records findings and knowledge gaps

## Usage Examples

### Starting a New Task
```powershell
# Add task to activeTasks
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$newTask = @{
    id = "task-001"
    title = "SEO Audit"
    description = "Full technical SEO audit for pctechguyonline.com"
    project = "pctechguyonline"
    priority = "high"
    status = "in_progress"
    startedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    progress = "0%"
    nextStep = "Check meta tags"
    context = @{
        filesAccessed = @()
        commandsRun = @()
        notes = ""
    }
}
$state.activeTasks += $newTask
$state.currentFocus.task = $newTask.title
$state.currentFocus.project = $newTask.project
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

### Updating Progress
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$task = $state.activeTasks | Where-Object { $_.id -eq "task-001" }
$task.progress = "40%"
$task.nextStep = "Check meta tags"
$task.lastProgress = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$task.context.notes = "Found 3 critical issues with meta descriptions"
$state.lastUpdated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

### Completing a Task
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$completedTask = $state.activeTasks | Where-Object { $_.id -eq "task-001" }
$completedTask.completedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$completedTask.outcome = "success"
$completedTask.notes = "Audit complete, found 5 critical issues"
$state.completedTasks += $completedTask
$state.activeTasks = $state.activeTasks | Where-Object { $_.id -ne "task-001" }
$state.currentFocus.task = $null
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

## Benefits

### 1. Continuity
- No work is lost on restart
- Seamless resume from interruption point
- User doesn't need to repeat instructions

### 2. Accountability
- Clear record of what was done and when
- Track progress on all tasks
- History of decisions and findings

### 3. Efficiency
- No time wasted re-explaining context
- Genie knows exactly where to pick up
- Priorities are maintained across sessions

### 4. Quality
- Context is preserved for better decisions
- Research findings are retained
- Knowledge gaps are tracked and filled

### 5. Scalability
- Can handle multiple concurrent tasks
- Supports complex workflows
- Integrates with other systems (aigen-studio, Vercel, etc.)

## Next Steps

### Immediate
1. ✅ State persistence system created
2. ⬜ Test state recovery on restart
3. ⬜ Verify all files are in place

### Short-term
1. Use state persistence in real tasks
2. Refine based on usage patterns
3. Add more detailed context tracking

### Medium-term
1. Integrate with aigen-studio project management
2. Add automated state backups
3. Create state visualization dashboard

### Long-term
1. Machine learning for task prioritization
2. Predictive context loading
3. Cross-agent state sharing

## Support

If you encounter issues with the state persistence system:

1. Check `docs/genie-state.json` for JSON syntax errors
2. Review `docs/genie-state-schema.md` for field definitions
3. Use `docs/genie-state-helpers.md` for troubleshooting commands
4. Check file permissions on `docs/` directory

---

**Created**: 2026-09-04  
**Maintained By**: Marketing Genie (COO)  
**Version**: 1.0.0
