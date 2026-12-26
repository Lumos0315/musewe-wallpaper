@echo off
setlocal
set "VAL=--remote-debugging-address=127.0.0.1 --remote-debugging-port=9235"
echo [musewe] Enabling WebView2 local debug port 127.0.0.1:9235 for Muse.Root.exe only...
reg add "HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Muse.Root.exe" /t REG_SZ /d "%VAL%" /f
if errorlevel 1 goto fail
reg add "HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Facebook.Muse_8xx8rvfyw5nnt!App" /t REG_SZ /d "%VAL%" /f
if errorlevel 1 goto fail
reg add "HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Muse.Root.exe" /t REG_SZ /d "%VAL%" /f
if errorlevel 1 goto fail
reg add "HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Facebook.Muse_8xx8rvfyw5nnt!App" /t REG_SZ /d "%VAL%" /f
if errorlevel 1 goto fail
echo.
echo [musewe] SUCCESS! Please fully quit Muse from system tray and reopen Muse.
reg query "HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments"
pause
exit /b 0
:fail
echo.
echo [musewe] FAILED: Please right-click this file and choose "Run as administrator".
pause
exit /b 1
