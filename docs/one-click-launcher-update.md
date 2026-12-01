# Aigen Studio - One-Click Launcher Update

## What Was Changed

### Before
The desktop shortcut "Aigen Studio.lnk" pointed to `launcher.ps1`, which showed an interactive menu:
```
1)  Start ALL   (Ollama + ComfyUI + Studio)
2)  Start Ollama
3)  Start ComfyUI
4)  Start Studio
5)  Stop ALL
6)  Stop ComfyUI
0)  Exit
```

### After
The shortcut now points to `start-all.ps1`, which:
1. **Immediately starts ngrok** (public HTTPS tunnel for FB/IG publishing)
2. **Immediately starts all services** (Ollama, ComfyUI, Studio)
3. **Opens the browser** to http://localhost:3000
4. **No menus, no prompts, no interaction required**
5. **Runs completely hidden** (no PowerShell windows)

## Files

### New Script: `start-all.ps1`
- **Location**: `C:\Users\simon\OneDrive\PCTECHGUY\aigen\start-all.ps1`
- **Purpose**: One-click launcher that starts everything automatically
- **Behavior**: Silent, hidden, no interaction

### Updated Shortcut: `Aigen Studio.lnk`
- **Location**: `C:\Users\simon\OneDrive\Desktop\Aigen Studio.lnk`
- **Target**: `powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "C:\Users\simon\OneDrive\PCTECHGUY\aigen\start-all.ps1"`
- **Working Directory**: `C:\Users\simon\OneDrive\PCTECHGUY\aigen`
- **Icon**: `C:\Users\simon\Downloads\favicon.ico`

## What Happens When You Click

1. **ngrok** starts - public HTTPS tunnel to port 3000
2. **Ollama** starts on port 11434 (if not already running)
3. **ComfyUI** starts on port 8188 (if not already running)
4. **Studio** starts on port 3000 (if not already running)
5. **Browser opens** to http://localhost:3000
6. **Everything runs in the background** - no windows, no prompts

## Service Ports

| Service | Port | Status Check |
|---------|------|--------------|
| ngrok | 4040 | Public tunnel (FB/IG media publishing) |
| Ollama | 11434 | AI model server |
| ComfyUI | 8188 | Image generation |
| Studio | 3000 | Web interface |

## Original Launcher

The original `launcher.ps1` is preserved for advanced users who want to:
- Start/stop individual services
- Check service status
- Use the interactive menu

To use the original launcher:
```powershell
powershell -ExecutionPolicy Bypass -File "C:\Users\simon\OneDrive\PCTECHGUY\aigen\launcher.ps1"
```

## Troubleshooting

### If services don't start
1. Check if ports are already in use
2. Verify Ollama is installed at the expected location
3. Verify ComfyUI is installed at the expected location
4. Verify ngrok is installed (`winget install ngrok`) and configured (`ngrok config check`)
5. Check Studio logs at `C:\Users\simon\OneDrive\PCTECHGUY\aigen\.local\app.log`

### If browser doesn't open
1. Manually navigate to http://localhost:3000
2. Check if Studio is running on port 3000

### If ngrok tunnel doesn't come up
1. Run `ngrok config check` to validate authtoken
2. Check the tunnel at http://127.0.0.1:4040/api/tunnels
3. If the public URL changed, update PUBLIC_BASE_URL in `.env.local` and `.local/settings.json`

### To stop all services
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

---

**Updated**: 2026-09-06  
**Maintained By**: The Genie (COO)
