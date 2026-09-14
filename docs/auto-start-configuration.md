# Aigen Studio - Auto-Start Configuration

## What Was Set Up

### Auto-Start on Windows Boot
Aigen Studio now starts automatically when Windows boots up. No user interaction required.

## Files Created

### Auto-Start Script
- **Location**: `C:\Users\simon\AppData\Roaming\Microsoft\Windows\Start Menu\Programs\Startup\Aigen Studio Auto-Start.vbs`
- **Purpose**: Runs the PowerShell script hidden on Windows startup
- **Behavior**: Silent, hidden, no windows

## What Happens on Boot

1. **Windows starts** and loads the Startup folder
2. **VBS wrapper runs** (completely hidden)
3. **PowerShell script starts** (hidden window)
4. **Waits 10 seconds** for network/services to be ready
5. **Starts ngrok** — public HTTPS tunnel (port 4040 API)
6. **Starts Ollama** on port 11434
7. **Starts ComfyUI** on port 8188
8. **Starts Studio** on port 3000
9. **Opens browser** to http://localhost:3000

## How It Works

### VBS Wrapper
The VBS script runs the PowerShell script with:
- `-WindowStyle Hidden` - No PowerShell window
- `-ExecutionPolicy Bypass` - Allows script to run
- `-NoProfile` - Faster startup
- `0, False` - Hidden window, don't wait

### PowerShell Script
The PowerShell script:
1. Checks if services are already running
2. Starts any services that aren't running
3. Waits for each service to be ready
4. Opens the browser

## Service Ports

| Service | Port | Startup Order |
|---------|------|---------------|
| ngrok | 4040 | 1st |
| Ollama | 11434 | 2nd |
| ComfyUI | 8188 | 3rd |
| Studio | 3000 | 4th |

## Startup Behavior

### First Boot
- All services start automatically
- Browser opens to http://localhost:3000
- Everything runs in background

### Subsequent Boots
- Services that are already running are skipped
- Only stopped services are started
- Browser always opens

## Manual Control

### To Disable Auto-Start
1. Open Startup folder: `shell:startup`
2. Delete `Aigen Studio Auto-Start.vbs`

### To Re-Enable Auto-Start
1. Open Startup folder: `shell:startup`
2. Create new VBS file with the auto-start script

### To Stop Services Manually
```powershell
# Stop ngrok
Get-NetTCPConnection -State Listen -LocalPort 4040 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# Stop Ollama
Get-NetTCPConnection -State Listen -LocalPort 11434 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# Stop ComfyUI
Get-NetTCPConnection -State Listen -LocalPort 8188 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }

# Stop Studio
Get-NetTCPConnection -State Listen -LocalPort 3000 -EA SilentlyContinue | ForEach-Object { Stop-Process -Id $_.OwningProcess -Force }
```

## Quick Access

### Desktop Shortcut
- **Location**: `C:\Users\simon\OneDrive\Desktop\Aigen Studio.lnk`
- **Behavior**: One-click start (same as auto-start)

### Startup Folder
- **Location**: `shell:startup`
- **File**: `Aigen Studio Auto-Start.vbs`

## Troubleshooting

### Auto-Start Not Working
1. Check if VBS file exists in Startup folder
2. Verify PowerShell execution policy allows scripts
3. Check Windows Event Viewer for startup errors

### Services Don't Start on Boot
1. Wait 30-60 seconds after login (services start in sequence)
2. Check if ports are already in use
3. Manually run desktop shortcut to test

### Browser Doesn't Open
1. Manually navigate to http://localhost:3000
2. Check if Studio is running on port 3000

## Notes

- **No windows appear** during auto-start
- **Services run in background** (ngrok, Ollama, ComfyUI, Studio)
- **Browser opens automatically** to the Studio interface
- **Safe to use** - services skip if already running
- **No impact on system performance** - only runs on boot
- **ngrok tunnel** must be running for FB/IG media publishing to work (PUBLIC_BASE_URL)
- **ngrok tunnel URL** may change on restart unless a reserved domain is configured; sync PUBLIC_BASE_URL if it changes

---

**Configured**: 2026-09-04  
**Maintained By**: Marketing Genie (COO)
