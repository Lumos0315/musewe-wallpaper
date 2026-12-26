@echo off
chcp 65001 >nul
powershell.exe -NoProfile -File "%~dp0build.ps1" %*
set "buildResult=%errorlevel%"
pause
exit /b %buildResult%
