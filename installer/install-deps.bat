@echo off
setlocal enabledelayedexpansion
title Aigen Studio - dependency installer

set "FALLBACK=https://pctechguy.app"
echo ============================================================
echo   Aigen Studio - installing required dependencies
echo   Node.js, Ollama, Python + Kokoro will be installed via winget.
echo   (If a download fails, this script falls back to %FALLBACK%)
echo ============================================================
echo.

REM ------------------------------------------------------------
REM 0. Ensure winget exists
REM ------------------------------------------------------------
where winget >NUL 2>NUL
if errorlevel 1 (
  echo [ERROR] winget is not available. Install Windows App Installer from the Microsoft Store first.
  pause
  exit /b 1
)

REM ------------------------------------------------------------
REM 1. Node.js (LTS) - runs the app
REM ------------------------------------------------------------
where node >NUL 2>NUL
if errorlevel 1 (
  echo.
  echo [1/5] Installing Node.js LTS via winget...
  winget install --id OpenJS.NodeJS.LTS -e --silent --accept-source-agreements --accept-package-agreements
) else (
  echo [1/5] Node.js already installed: node !node!
)

REM ------------------------------------------------------------
REM 2. Ollama - local LLM for text / marketing
REM ------------------------------------------------------------
tasklist /FI "IMAGENAME eq ollama.exe" 2>NUL | find /I "ollama.exe" >NUL
if errorlevel 1 (
  echo.
  echo [2/5] Installing Ollama via winget...
  winget install --id Ollama.Ollama -e --silent --accept-source-agreements --accept-package-agreements
  set "OLLAMA_NEW=1"
) else (
  echo [2/5] Ollama already running.
)

REM ------------------------------------------------------------
REM 3. Python 3.11 + Kokoro - text-to-speech
REM ------------------------------------------------------------
where python >NUL 2>NUL
if errorlevel 1 (
  echo.
  echo [3/5] Installing Python 3.11 via winget...
  winget install --id Python.Python.3.11 -e --silent --accept-source-agreements --accept-package-agreements
)
echo.
echo [3/5] Installing Kokoro TTS (pip)...
python -m pip install --quiet kokoro-onnx soundfile
if errorlevel 1 echo   [warn] Kokoro install failed - the Speech tab will show an error until fixed.

REM ------------------------------------------------------------
REM 4. ComfyUI portable - images / video
REM ------------------------------------------------------------
echo.
echo [4/5] ComfyUI check...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0install-comfy.ps1" -FallbackUrl "%FALLBACK%"

REM ------------------------------------------------------------
REM 5. Default Ollama model
REM ------------------------------------------------------------
echo.
echo [5/5] Ollama model check...
set "DEFAULT_MODEL=qwen2.5:14b-instruct"
if defined OLLAMA_NEW (
  echo   A default model has not been pulled yet.
  set /p PULLMODEL="  Pull %DEFAULT_MODEL% now? - approx several GB [Y/N]: "
  if /I "!PULLMODEL!"=="Y" (
    ollama pull %DEFAULT_MODEL%
  )
) else (
  echo   Skipping model pull - Ollama was already installed. Use the Models tab in the app to pull models.
)

echo.
echo ============================================================
echo   Dependencies finished. ComfyUI models (flux/wan/etc.) must
echo   be added later via the app or ComfyUI manager - see README.
echo   You can now start Aigen Studio from the Start Menu.
echo ============================================================
echo.
pause
exit /b 0
