@echo off
cd /d "%~dp0"
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Server.ps1" -Aktion einrichten
echo.
pause
