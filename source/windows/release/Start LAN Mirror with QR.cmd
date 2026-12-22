@echo off
powershell.exe -NoProfile -ExecutionPolicy Bypass -File "%~dp0Start-LanMirror.ps1" -Qr
if errorlevel 1 pause
