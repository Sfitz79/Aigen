# Genie State Persistence Schema

## Overview

The Genie maintains persistent state across sessions/restarts using `docs/genie-state.json`. This ensures the Genie remembers what it was doing, where it left off, and can seamlessly continue work after any interruption.

The canonical current schema uses an object for `currentFocus`, an object array for
`activeTasks` and `queuedTasks` (each task has a `title`), a string for `nextStep`,
and one of `active`, `paused`, `completed` or `interrupted` for `session.status`.
`nextStepsHistory` preserves older accumulated next-step notes. Readers in
`src/lib/genieState.js` tolerate the earlier array/string shapes while state is
migrated. Run `node scripts/normalise-genie-state.mjs` for a preview, then add
`--apply` to back up and normalise the local state; regenerate the injected brief
with `scripts/update-genie-state-brief.ps1`.

## File Location

```
C:\Users\simon\OneDrive\PCTECHGUY\aigen\docs\genie-state.json
```

## Schema Structure

### 1. Version & Metadata
```json
{
  "version": "1.0.0",
  "lastUpdated": "2026-09-04T00:00:00Z"
}
```
- `version`: Schema version for future compatibility
- `lastUpdated`: ISO timestamp of last state update

### 2. Session Information
```json
{
  "session": {
    "id": "session-001",
    "startedAt": "2026-09-04T00:00:00Z",
    "lastActivity": "2026-09-04T00:00:00Z",
    "status": "active"
  }
}
```
- `id`: Unique session identifier
- `startedAt`: When this session started
- `lastActivity`: Last time state was updated
- `status`: "active", "paused", "completed", "interrupted"

### 3. Current Focus
```json
{
  "currentFocus": {
    "task": "task-id or description",
    "project": "project-name",
    "priority": "high|medium|low",
    "notes": "Context about what's happening"
  }
}
```
- Tracks what the Genie is currently working on
- `null` values indicate no active focus

### 4. Task Queues

#### Active Tasks
```json
{
  "activeTasks": [
    {
      "id": "task-001",
      "title": "SEO Audit for pctechguyonline.com",
      "description": "Full technical SEO audit",
      "project": "pctechguyonline",
      "priority": "high",
      "status": "in_progress",
      "startedAt": "2026-09-04T00:00:00Z",
      "lastProgress": "2026-09-04T00:00:00Z",
      "progress": "40%",
      "nextStep": "Check meta tags",
      "context": {
        "filesAccessed": ["docs/seo-guidelines.md"],
        "commandsRun": ["npm run audit"],
        "notes": "Found 3 critical issues"
      }
    }
  ]
}
```

#### Queued Tasks
```json
{
  "queuedTasks": [
    {
      "id": "task-002",
      "title": "Create social media calendar",
      "priority": "medium",
      "estimatedStart": "2026-09-05",
      "dependencies": ["task-001"],
      "notes": "Waiting for SEO audit to complete"
    }
  ]
}
```

#### Completed Tasks
```json
{
  "completedTasks": [
    {
      "id": "task-000",
      "title": "Initial brand guidelines",
      "completedAt": "2026-09-03T18:00:00Z",
      "outcome": "success",
      "notes": "Created docs/brand-guidelines.md"
    }
  ]
}
```

#### Failed Tasks
```json
{
  "failedTasks": [
    {
      "id": "task-f001",
      "title": "Deploy to Vercel",
      "failedAt": "2026-09-03T12:00:00Z",
      "error": "Build failed - missing env var",
      "resolution": "Added VERCEL_TOKEN to .env",
      "retryCount": 1
    }
  ]
}
```

### 5. Context State
```json
{
  "context": {
    "currentProject": "pc-builder",
    "lastFileAccessed": "app/Http/Controllers/BuilderController.php",
    "lastCommandRun": "php artisan serve",
    "environmentState": {
      "serverRunning": true,
      "port": 8000,
      "debugMode": false
    }
  }
}
```

### 6. Knowledge State
```json
{
  "knowledge": {
    "lastMarketCheck": "2026-09-04T00:00:00Z",
    "lastCompetitorAnalysis": "2026-09-03",
    "lastPricingUpdate": "2026-09-04",
    "pendingResearch": [
      {
        "topic": "DDR5 pricing trends",
        "priority": "medium",
        "addedAt": "2026-09-04"
      }
    ]
  }
}
```

### 7. Agent State
```json
{
  "agents": {
    "lastTraining": "2026-09-03",
    "performanceNotes": [
      {
        "agent": "seo-auditor",
        "note": "Needs updated Google algorithm knowledge",
        "date": "2026-09-03"
      }
    ],
    "pendingUpdates": [
      {
        "agent": "content-writer",
        "update": "Add UK PC market pricing data",
        "priority": "high"
      }
    ]
  }
}
```

### 8. Quality State
```json
{
  "quality": {
    "lastAudit": "2026-09-03",
    "pendingReviews": [
      {
        "type": "blog-post",
        "title": "Best Gaming PCs Under £1000",
        "status": "awaiting_review",
        "submittedAt": "2026-09-04"
      }
    ],
    "issuesFound": [
      {
        "severity": "critical",
        "description": "Incorrect GPU pricing on builder",
        "file": "app/Services/ComponentService.php",
        "status": "fixed"
      }
    ]
  }
}
```

## State Update Protocol

### When to Update State

1. **On Session Start**: Read `genie-state.json`, update `session.status` to "active"
2. **On Task Start**: Add to `activeTasks`, update `currentFocus`
3. **On Progress**: Update `progress`, `nextStep`, `lastProgress` in active task
4. **On Task Complete**: Move from `activeTasks` to `completedTasks`
5. **On Task Fail**: Move from `activeTasks` to `failedTasks`
6. **On Session End**: Update `session.status` to "paused" or "completed"
7. **On Error**: Log to `failedTasks` with error details

### Update Process

```javascript
// Pseudo-code for state update
function updateState(updates) {
  const state = readJSON('docs/genie-state.json');
  const newState = deepMerge(state, updates);
  newState.lastUpdated = new Date().toISOString();
  newState.session.lastActivity = new Date().toISOString();
  writeJSON('docs/genie-state.json', newState);
}
```

### State Recovery

On restart, the Genie should:

1. Read `docs/genie-state.json`
2. Check `session.status`:
   - If "active" → Session was interrupted, resume from `currentFocus`
   - If "paused" → intentional pause, check `queuedTasks`
   - If "completed" → Start fresh or check `queuedTasks`
3. Validate all `activeTasks` still exist and are relevant
4. Update `session.status` to "active"
5. Continue from `currentFocus` or start highest priority queued task

## Best Practices

### 1. Granular Updates
- Update state frequently, not just at task completion
- Include enough context to resume without asking questions

### 2. Meaningful Notes
- Don't just say "working on it"
- Say "Found 3 SEO issues in meta tags, fixing now"

### 3. Context Preservation
- Track files accessed, commands run, decisions made
- Include enough detail that another agent could pick up the work

### 4. Error Logging
- Always log failures with full error details
- Include resolution steps for future reference

### 5. Regular Audits
- Weekly: Review `completedTasks` for patterns
- Monthly: Clean up old completed tasks (keep last 30 days)
- Quarterly: Review schema for improvements

## Integration with Other Systems

### aigen-studio Integration
- Sync task status with aigen-studio project management
- Update build panel when pc-builder tasks are active

### Vercel Deployment
- Track deployment status in `context.environmentState`
- Log deploy failures in `failedTasks`

### Agent Training
- Track agent performance in `agents.performanceNotes`
- Schedule training updates in `agents.pendingUpdates`

## Troubleshooting

### State File Corrupted
1. Check `docs/genie-state.json` for JSON syntax errors
2. Use backup from `docs/genie-state-backup.json` if available
3. Rebuild state from `completedTasks` and `failedTasks`

### State Not Updating
1. Verify file permissions on `docs/` directory
2. Check for concurrent write conflicts
3. Ensure `lastUpdated` timestamp is advancing

### Tasks Not Resuming
1. Check `currentFocus` for null values
2. Verify `activeTasks` array is not empty
3. Review `session.status` for correct state

## Example Recovery Scenario

**Scenario**: Genie was working on SEO audit, server crashed

**Recovery Steps**:
1. Read `genie-state.json`
2. Find `session.status: "active"`
3. Find `currentFocus.task: "SEO Audit for pctechguyonline.com"`
4. Find matching task in `activeTasks` with `progress: "40%"`
5. Read `context.lastFileAccessed: "docs/seo-checklist.md"`
6. Resume from `nextStep: "Check meta tags"`
7. Update `session.lastActivity` to now
8. Continue work seamlessly

---

**Last Updated**: 2026-09-04  
**Schema Version**: 1.0.0  
**Maintained By**: The Genie (COO)
