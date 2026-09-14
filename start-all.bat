@echo off
setlocal enabledelayedexpansion
title Aigen Studio Launcher

set "APP_DIR=%~dp0"

echo ============================================
echo   Aigen Studio - one-click local launch
echo ============================================

REM --- 0. Check that Node.js is installed ---
where node >NUL 2>&1
if errorlevel 1 (
  echo [!] Node.js is not installed or not in PATH.
  echo     Install it from https://nodejs.org/ or run the installer.
  goto :end
)

REM --- 1. ngrok public tunnel (media publishing pipeline) ---
REM    PUBLIC_BASE_URL must point at this tunnel so FB/IG can fetch media.
echo [1/4] Starting ngrok public tunnel ^(for FB/IG media publishing^)...
powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'ngrok.exe' -ArgumentList 'http','3000' -WindowStyle Hidden"
timeout /t 5 /nobreak >NUL

REM --- 2. Ollama (marketing text, headless) ---
REM    OLLAMA_KEEP_ALIVE ensures VRAM is released after 5 min idle,
REM    leaving full 16GB VRAM free for ComfyUI image/video generation.
set OLLAMA_KEEP_ALIVE=5m
set OLLAMA_NUM_PARALLEL=1

netstat -ano 2>NUL | findstr :11434 | findstr LISTENING >NUL
if errorlevel 1 (
  echo [2/4] Starting Ollama ^(headless, keep-alive=5m^)...
  set "OLLAMA_EXE="
  if exist "%LOCALAPPDATA%\Programs\Ollama\ollama.exe" set "OLLAMA_EXE=%LOCALAPPDATA%\Programs\Ollama\ollama.exe"
  if not defined OLLAMA_EXE if exist "%USERPROFILE%\AppData\Local\Programs\Ollama\ollama.exe" set "OLLAMA_EXE=%USERPROFILE%\AppData\Local\Programs\Ollama\ollama.exe"
  if defined OLLAMA_EXE (
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath '!OLLAMA_EXE!' -ArgumentList 'serve' -WindowStyle Hidden"
    timeout /t 3 /nobreak >NUL
  ) else (
    echo   [warn] Ollama not found - install it or run 'ollama serve'
  )
) else (
  echo [2/4] Ollama already running on port 11434
)

REM --- 2. ComfyUI (image + video) ---
netstat -ano 2>NUL | findstr :8188 | findstr LISTENING >NUL
if errorlevel 1 (
  echo [3/4] Starting ComfyUI...
  set "COMFY_DIR="
  if exist "%LOCALAPPDATA%\ComfyUI_windows_portable\run_nvidia_gpu.bat" set "COMFY_DIR=%LOCALAPPDATA%\ComfyUI_windows_portable"
  if not defined COMFY_DIR if exist "%APP_DIR%ComfyUI_windows_portable\run_nvidia_gpu.bat" set "COMFY_DIR=%APP_DIR%ComfyUI_windows_portable"
  if not defined COMFY_DIR if exist "%USERPROFILE%\ComfyUI_windows_portable\run_nvidia_gpu.bat" set "COMFY_DIR=%USERPROFILE%\ComfyUI_windows_portable"
  if not defined COMFY_DIR if exist "F:\ComfyUI_windows_portable\run_nvidia_gpu.bat" set "COMFY_DIR=F:\ComfyUI_windows_portable"
  if defined COMFY_DIR (
    echo   Launching !COMFY_DIR!\run_nvidia_gpu.bat ^(headless^)...
    powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','!COMFY_DIR!\run_nvidia_gpu.bat' -WorkingDirectory '!COMFY_DIR!' -WindowStyle Hidden"
    call :wait_comfy
  ) else (
    echo   [warn] ComfyUI not found - image/video tabs will show connection errors.
    echo   Install it via the app installer, or place ComfyUI_windows_portable here.
  )
) else (
  echo [3/4] ComfyUI already running on port 8188
)

timeout /t 2 /nobreak >NUL

REM --- 3. Aigen Studio app ---
if not exist "%APP_DIR%.local" mkdir "%APP_DIR%.local"
netstat -ano 2>NUL | findstr :3000 | findstr LISTENING >NUL
if errorlevel 1 (
  echo [4/4] Starting Aigen Studio at http://localhost:3000 ^(headless; HTTPS on port 3443^)...
  powershell -NoProfile -WindowStyle Hidden -Command "Start-Process -FilePath 'cmd.exe' -ArgumentList '/c','set NODE_ENV=production^&^& npm run start -- -H 0.0.0.0 ^> .local\app.log 2^>^&1' -WorkingDirectory '%APP_DIR%' -WindowStyle Hidden"
  timeout /t 8 /nobreak >NUL
  start "" "http://localhost:3000"
) else (
  echo [4/4] Aigen Studio already running on port 3000 - opening browser...
  start "" "http://localhost:3000"
)

echo.
echo Done. ngrok, Ollama, ComfyUI and Aigen Studio all run headless in the background.
echo  - ngrok:        public HTTPS tunnel for FB/IG media publishing
echo  - Ollama:       port 11434 ^(hidden, VRAM auto-clears after 5m idle^)
echo  - ComfyUI:      port 8188 ^(hidden^)
echo  - Aigen Studio: http://localhost:3000 ^(hidden, log at .local\app.log^)
echo                   HTTPS mirror on https://localhost:3443 ^(self-signed cert^)

goto :end

REM ============================================
REM Subroutine: wait for ComfyUI to open port 8188
REM ============================================
:wait_comfy
set "COMFY_WAIT=0"
:comfy_wait_loop
netstat -ano 2>NUL | findstr :8188 | findstr LISTENING >NUL
if not errorlevel 1 (
  echo   ComfyUI is up on port 8188.
  goto :eof
)
set /a COMFY_WAIT+=1
if "%COMFY_WAIT%" GEQ "20" (
  echo   [warn] ComfyUI did not come up on port 8188 yet - check NVIDIA drivers / VC redist.
  goto :eof
)
timeout /t 2 /nobreak >NUL
goto :comfy_wait_loop

:end
endlocal
