@echo off
rem Start the local blog maintenance tool.
setlocal enabledelayedexpansion
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
    echo [ERROR] Node.js not found in PATH.
    pause
    exit /b 1
)

rem ---- Free port 4321: kill any old instance occupying it before starting ----
echo Checking port 4321 for an old instance...
for /f "tokens=5" %%p in ('netstat -ano ^| findstr /C:":4321 " ^| findstr /C:"LISTENING"') do (
    if not "%%p"=="0" (
        echo   Stopping old process PID %%p
        taskkill /F /PID %%p >nul 2>nul
    )
)

echo Starting blog tool at http://127.0.0.1:4321 ...
start "" "http://127.0.0.1:4321"
node server.js
pause
