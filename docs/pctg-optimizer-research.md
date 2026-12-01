# PCTG Optimizer Pro — Research & Improvement Recommendations (summary)

**Date:** 2026-10-27
**Full report:** `pcpitstop-system optimizer/pcpitstop-optimizer/docs/improvement-research.md`

## Key Findings

The PCTG Optimizer Pro is an Electron + PowerShell Windows optimizer with 22 script modules. Feature-rich but has gaps vs modern competitors (Razer Cortex, CCleaner, Winhance, Hone.gg).

## Top Improvements (Priority Order)

### P0 (High Impact, Low Effort)
1. **Replace fake GPU data** — `Math.random()` in `main.js` `getGpuInfo()` → real WMI queries
2. **One-click "Recommended" preset** — auto-select safe, high-impact tweaks based on system detection
3. **Auto-create System Restore point** before any optimization (restore.ps1 exists but isn't auto-triggered)
4. **Dark mode toggle** — CSS variables + Electron `nativeTheme`

### P1 (High Impact, Medium Effort)
5. **Undo/revert system** — `tweak-log.json` tracking every applied tweak with original/new values + revert button
6. **Windows 11 24H2/25H2 optimizations** — VBS/Memory Integrity disable, Recall disable, Efficiency Mode, Delivery Optimization peering, Copilot disable
7. **SSD SMART health monitoring** — `Get-StorageReliabilityCounter` via PowerShell
8. **Scheduled maintenance** — Windows Task Scheduler via `schtasks.exe`

### P2 (Medium Impact, Medium Effort)
9. **Driver updater** — GPU/audio/network/chipset driver version checking
10. **Per-game profiles** — detect Steam/Epic/Xbox games, apply game-specific tweaks
11. **Thermal monitoring** — CPU/GPU temps with alerts
12. **Progress bars + toast notifications**

### P3 (Lower Priority)
13. Remove obfuscation (red flag for AV), use ASAR packaging
14. Script signature verification (SHA256 hashes)
15. "Scan Only" mode (no admin required)
16. Search/filter for 100+ tasks

## Code Quality Issues
- Fake GPU usage data (`Math.round(Math.random() * 30 + 10)`)
- No persistence of applied tweaks (scripts cleared on startup)
- No script signature verification (PowerShell runs with `-ExecutionPolicy Bypass`)
- `no-sandbox` Chromium flag (security risk)
- Silent error handling (`catch { return default }` with no logging)
- Obfuscation triggers AV false positives

## Security Improvements
- Auto-elevates to admin with no UAC explanation
- No registry backup before tweaks
- No automatic restore point creation
- No "scan only" mode without admin rights

## UX Improvements
- No progress bars for long operations
- No visual before/after comparison charts
- No toast notifications
- No search/filter for 100+ tasks
- No dark mode

---

*Research by Genie (AI Chief Executive) on 2026-10-27.*
