@echo off
echo [musewe] Removing WebView2 debug port policy for Muse.Root.exe...
reg delete "HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Muse.Root.exe" /f 2>nul
reg delete "HKCU\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Facebook.Muse_8xx8rvfyw5nnt!App" /f 2>nul
reg delete "HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Muse.Root.exe" /f 2>nul
reg delete "HKLM\Software\Policies\Microsoft\Edge\WebView2\AdditionalBrowserArguments" /v "Facebook.Muse_8xx8rvfyw5nnt!App" /f 2>nul
echo [musewe] Done. Restart Muse to restore default.
pause
