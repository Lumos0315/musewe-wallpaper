@echo off
chcp 65001 >nul
node "%~dp0daemon.mjs" --preview
if errorlevel 1 pause
