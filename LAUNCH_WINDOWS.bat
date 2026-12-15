@echo off
setlocal
title SHAMS-Guard Launcher
cd /d "%~dp0"

set "WOKWI_URL=https://wokwi.com/projects/new/esp32"
if exist "wokwi\WOKWI_LINK.txt" (
  set /p WOKWI_URL=<"wokwi\WOKWI_LINK.txt"
)

echo ==================================================
echo   SHAMS-Guard - One-Click Launcher (Windows)
echo ==================================================

where python >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Python 3 is not installed. Download it from https://www.python.org/downloads/
  pause
  exit /b 1
)
where node >nul 2>nul
if errorlevel 1 (
  echo [ERROR] Node.js is not installed. Download it from https://nodejs.org/
  pause
  exit /b 1
)

if not exist ".venv\Scripts\python.exe" (
  echo [1/4] Creating Python virtual environment...
  python -m venv .venv
)

if not exist ".venv\.installed" (
  echo [2/4] Installing Python dependencies (first run only)...
  .venv\Scripts\python.exe -m pip install -q -r requirements.txt
  echo ok > .venv\.installed
)

if not exist "ml\metrics.json" (
  echo [2.5/4] Training TinyML model...
  .venv\Scripts\python.exe ml\train_tinyml.py
)

if not exist "frontend\node_modules\.bin\vite.cmd" (
  echo [3/4] Installing Frontend dependencies (first run only)...
  pushd frontend
  call npm install
  popd
)

echo [4/4] Starting SHAMS-Guard Backend (:8000) and Web App (:5173)...
start "SHAMS-Guard API" /min cmd /c ".venv\Scripts\python.exe -m uvicorn backend.main:app --host 127.0.0.1 --port 8000"
start "SHAMS-Guard Web UI" /min cmd /c "cd /d frontend && npx vite --host 127.0.0.1 --port 5173 --strictPort"

echo Waiting for servers to come up...
timeout /t 4 /nobreak >nul

echo Opening Web App, Wokwi Hardware, and Report in your browser...
start "" "http://127.0.0.1:5173"
start "" "%WOKWI_URL%"
start "" "%~dp0report\SHAMS-Guard_Report.html"

echo.
echo SHAMS-Guard is running!
echo   Web App : http://127.0.0.1:5173
echo   API     : http://127.0.0.1:8000
echo   Hardware: %WOKWI_URL%
echo.
echo Keep the minimized API and UI windows open during your demo.
pause
