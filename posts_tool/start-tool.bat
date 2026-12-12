@echo off
rem Start the local blog maintenance tool.
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found in PATH.
    pause
    exit /b 1
)
echo Starting blog tool at http://127.0.0.1:4321 ...
start "" "http://127.0.0.1:4321"
node server.js
pause
