# Marketing Genie State Update Helpers

## Quick Reference

### Reading State
```powershell
# Read current state
Get-Content "docs\genie-state.json" | ConvertFrom-Json

# Read session context
Get-Content "docs\genie-session.md"

# Read the always-injected state brief
Get-Content "docs\genie-state-brief.md"
```

> **Remember**: `docs\genie-state-brief.md` is auto-loaded into every session via `instructions` in `opencode.json`. After ANY state change, rebuild it so the next launch starts with accurate memory:
>
> ```powershell
> powershell -ExecutionPolicy Bypass -File scripts\update-genie-state-brief.ps1
> ```

### Updating State

#### Update Current Focus
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$state.currentFocus = @{
    task = "SEO Audit"
    project = "pctechguyonline"
    priority = "high"
    notes = "Checking meta tags"
}
$state.lastUpdated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.session.lastActivity = $state.lastUpdated
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

#### Add Active Task
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$newTask = @{
    id = "task-" + (Get-Date -Format "yyyyMMddHHmmss")
    title = "New Task Title"
    description = "Task description"
    project = "project-name"
    priority = "high"
    status = "in_progress"
    startedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    lastProgress = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    progress = "0%"
    nextStep = "First step"
    context = @{
        filesAccessed = @()
        commandsRun = @()
        notes = ""
    }
}
$state.activeTasks += $newTask
$state.currentFocus.task = $newTask.title
$state.currentFocus.project = $newTask.project
$state.currentFocus.priority = $newTask.priority
$state.lastUpdated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.session.lastActivity = $state.lastUpdated
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

#### Complete Task
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$taskId = "task-001"
$completedTask = $state.activeTasks | Where-Object { $_.id -eq $taskId }
$completedTask.completedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$completedTask.outcome = "success"
$completedTask.notes = "Completed successfully"
$state.completedTasks += $completedTask
$state.activeTasks = $state.activeTasks | Where-Object { $_.id -ne $taskId }
$state.currentFocus.task = $null
$state.lastUpdated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.session.lastActivity = $state.lastUpdated
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

#### Log Failed Task
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$failedTask = @{
    id = "task-f" + (Get-Date -Format "yyyyMMddHHmmss")
    title = "Failed Task Title"
    failedAt = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
    error = "Error message"
    resolution = "How to fix"
    retryCount = 0
}
$state.failedTasks += $failedTask
$state.lastUpdated = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.session.lastActivity = $state.lastUpdated
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

### Session Management

#### Start Session
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$state.session.status = "active"
$state.session.lastActivity = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.lastUpdated = $state.session.lastActivity
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

#### Pause Session
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$state.session.status = "paused"
$state.session.lastActivity = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.lastUpdated = $state.session.lastActivity
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

#### End Session
```powershell
$state = Get-Content "docs\genie-state.json" | ConvertFrom-Json
$state.session.status = "completed"
$state.session.lastActivity = (Get-Date).ToUniversalTime().ToString("yyyy-MM-ddTHH:mm:ssZ")
$state.lastUpdated = $state.session.lastActivity
$state | ConvertTo-Json -Depth 10 | Set-Content "docs\genie-state.json"
```

## Checklist

### On Session Start
- [x] `docs\genie-state-brief.md` auto-injected (instructions in opencode.json)
- [ ] Read `docs\genie-state.json` for full detail
- [ ] Read `docs\genie-session.md`
- [ ] Check `session.status`
- [ ] Validate `activeTasks`
- [ ] Update `session.status` to "active"
- [ ] Update `session.lastActivity`
- [ ] Write state back to file

### During Work
- [ ] Update `currentFocus` when starting task
- [ ] Update `progress` and `nextStep` regularly
- [ ] Move completed tasks to `completedTasks`
- [ ] Log failed tasks to `failedTasks`
- [ ] Add decisions to `genie-session.md`
- [ ] Add research findings to `genie-session.md`
- [ ] Rebuild the brief: `powershell -File scripts\update-genie-state-brief.ps1`

### On Session End
- [ ] Update `session.status` to "paused" or "completed"
- [ ] Update `currentFocus` with resume point
- [ ] Update `session.lastActivity`
- [ ] Write final state to file
- [ ] Update `genie-session.md` with context
- [ ] Rebuild the brief: `powershell -File scripts\update-genie-state-brief.ps1`

## Troubleshooting

### State File Not Updating
1. Check file permissions on `docs\` directory
2. Verify JSON syntax is valid
3. Ensure `lastUpdated` timestamp is advancing

### Tasks Not Resuming
1. Check `currentFocus` for null values
2. Verify `activeTasks` array is not empty
3. Review `session.status` for correct state

### State File Corrupted
1. Check `docs\genie-state.json` for JSON errors
2. Use backup if available
3. Rebuild from `completedTasks` and `failedTasks`

---

**Last Updated**: 2026-09-04  
**Maintained By**: Marketing Genie (COO)
