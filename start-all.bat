@echo off
setlocal
title Aigen Studio Launcher
echo ============================================
echo   Aigen Studio - Vercel-first launch
echo   Local:  Docker, Ollama, ComfyUI
echo   App:    https://aigen.pctechguy.app
echo ============================================
echo.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-all.ps1" %*
echo.
echo Done. If the browser did not open, visit https://aigen.pctechguy.app
endlocal