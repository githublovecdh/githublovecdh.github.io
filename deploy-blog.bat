@echo off
rem Hexo blog deploy script. Usage: deploy-blog.bat [commit message]
chcp 65001 >nul
setlocal
cd /d "%~dp0"

echo [1/4] hexo clean ...
call npm.cmd run clean
if errorlevel 1 goto :fail

echo [2/4] hexo generate ...
call npm.cmd run build
if errorlevel 1 goto :fail

echo [3/4] git add / commit ...
git add -A
git diff --cached --quiet
if errorlevel 1 goto :has_changes
echo No changes to commit. Skip commit, still try push.
goto :do_push

:has_changes
set "MSG=%~1"
if "%MSG%"=="" set "MSG=blog update"
git commit -m "%MSG%"
if errorlevel 1 goto :fail

:do_push
echo [4/4] git push (triggers GitHub Actions deploy) ...
git push
if errorlevel 1 goto :fail

echo.
echo ============================================
echo  Done! Actions is building. Live in 1-2 min:
echo  https://githublovecdh.github.io/personal-website/
echo  Progress: https://github.com/githublovecdh/personal-website/actions
echo ============================================
pause
goto :eof

:fail
echo.
echo [FAILED] Check errors above.
echo  - git push rejected: run "git pull --rebase" then retry
echo  - npm errors: this script already uses npm.cmd
pause
exit /b 1
