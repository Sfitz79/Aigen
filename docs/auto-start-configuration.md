# Aigen Studio - Auto-Start Configuration (Vercel-first)

## What Was Set Up

Aigen Studio now starts automatically when Windows boots up. No user interaction required.

The **studio app itself runs on Vercel** (`https://aigen.pctechguy.app`) — auto-start only restores the **local services** the app depends on (Docker self-hosted stack, Ollama, ComfyUI) and then opens the production app.

## Files Created

### Auto-Start Script
- **Location**: `C:\Users\simon\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\Aigen Studio Auto-Start.vbs`
- **Purpose**: Runs the PowerShell wrapper hidden on Windows startup
- **Behavior**: Silent, hidden, no windows

### Auto-Start Wrapper
- **Location**: `Startup\Aigen Studio Auto-Start.ps1`
- **Purpose**: Thin wrapper around `start-all.ps1` (single source of truth for the launch order)

## What Happens on Boot

1. **Windows starts** and loads the Startup folder
2. **VBS wrapper runs** (completely hidden)
3. **PowerShell wrapper waits 10 seconds** for network/services to be ready
4. **Starts Docker Desktop** and waits for the engine
5. **Starts the self-hosted compose stack** (Matomo, Listmonk, ActivePieces, Mixpost, LinkStack — the `aigen` compose service is not started; the studio is Vercel-hosted)
6. **Starts Ollama** on port 11434
7. **Starts ComfyUI** on port 8188
8. **Verifies the production app** `https://aigen.pctechguy.app` is reachable
9. **Opens the browser** to `https://aigen.pctechguy.app`

## How It Works

### VBS Wrapper
The VBS script runs the PowerShell wrapper with:
- `-WindowStyle Hidden` - No PowerShell window
- `-ExecutionPolicy Bypass` - Allows script to run
- `-NoProfile` - Faster startup
- `0, False` - Hidden window, don't wait

### PowerShell Wrapper
The wrapper calls `start-all.ps1 -NoBrowser` (so no browser pops at boot unless the docs step changed it), which:
1. Checks if services are already running
2. Starts any services that aren't running (Docker -> compose -> Ollama -> ComfyUI)
3. Verifies the Vercel app responds 200
4. Opens the browser

## Service Ports

| Service | Port | Startup Order | Note |
|---------|------|---------------|------|
| Docker Desktop | - | 1st | engine wait up to 3 min |
| Compose stack | varied | 2nd | Matomo/Listmonk/ActivePieces/Mixpost/LinkStack |
| Ollama | 11434 | 3rd | |
| ComfyUI | 8188 | 4th | |
| App (Vercel) | 443 | verify | `https://aigen.pctechguy.app` |

## Startup Behavior

### First Boot
- Local services start automatically (Docker, Ollama, ComfyUI)
- Production app is verified and opened: `https://aigen.pctechguy.app`
- Everything local runs in background

### Subsequent Boots
- Services that are already running are skipped
- Only stopped services are started
- Browser always opens the production app

### Local Dev Mode
The old local node server (`server.js` on :3000), cloudflared tunnel and ngrok are **dev-only** and **no longer started automatically**. To work locally:

```powershell
powershell -ExecutionPolicy Bypass -File C:\Users\simon\OneDrive\PCTECHGUY\aigen\start-all.ps1 -Dev
```

This boots the local node server and opens `http://localhost:3000` (no ngrok/cloudflared — the public lane is Vercel).

## Manual Control

### To Disable Auto-Start
1. Open Startup folder: `shell:startup`
2. Delete `Aigen Studio Auto-Start.vbs` and `Aigen Studio Auto-Start.ps1`

### To Re-Enable Auto-Start
1. Open Startup folder: `shell:startup`
2. Recreate the VBS + PS1 files (see the launcher repo or ask the Genie)

### To Stop Services Manually
```powershell
# Stop Ollama
Get-NetTCPConnection -State Listen -LocalPort 11434 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# Stop ComfyUI
Get-NetTCPConnection -State Listen -LocalPort 8188 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# Stop the compose stack + Docker Desktop + WSL (full local stop)
powershell -ExecutionPolicy Bypass -File C:\Users\simon\OneDrive\PCTECHGUY\aigen\scripts\stop-all-services.ps1
```

## Quick Access

### Desktop Shortcut
- **Location**: `C:\Users\simon\OneDrive\Desktop\Aigen Studio.lnk`
- **Behavior**: One-click start (same as auto-start) — boots local infra and opens the Vercel-hosted app

### Startup Folder
- **Location**: `shell:startup`
- **Files**: `Aigen Studio Auto-Start.vbs` + `Aigen Studio Auto-Start.ps1`

## Troubleshooting

### Auto-Start Not Working
1. Check if VBS + PS1 files exist in the Startup folder
2. Verify PowerShell execution policy allows scripts
3. Check Windows Event Viewer for startup errors

### Services Don't Start on Boot
1. Wait 30-60 seconds after login (Docker boots first, then the rest)
2. Check if ports are already in use (idempotent - skips anything already up)
3. Manually run the desktop shortcut to test

### App Doesn't Open / Browser Doesn't Load
1. Verify the Vercel deployment: `Invoke-WebRequest https://aigen.pctechguy.app`
2. If it fails, check the Vercel dashboard for deployment status
3. The local node server is NOT what serves the app anymore — don't look at :3000 unless you passed `-Dev`

## Notes

- **No windows appear** during auto-start
- **Local services run in background** (Docker, Ollama, ComfyUI)
- **The app is on Vercel** — browser opens to `https://aigen.pctechguy.app`
- **Safe to use** - services skip if already running
- **No impact on system performance** - only runs on boot
- **ngrok/cloudflared are dev-only** and no longer start automatically (the public lane is Vercel; OAuth callbacks go via `https://social.pctechguy.app`)

---

**Configured**: 2026-09-04 (original) / reworked 2026-09-29 (Vercel-first)  
**Maintained By**: The Genie (COO)