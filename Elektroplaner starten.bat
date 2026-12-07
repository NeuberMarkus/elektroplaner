@echo off
title Elektroplaner
cd /d "%~dp0"
set "PATH=%LOCALAPPDATA%\Programs\node-v26.13.1-win-x64;%PATH%"

where node >nul 2>nul
if errorlevel 1 (
  echo Node.js wurde nicht gefunden. Bitte Claude fragen.
  pause
  exit /b 1
)

if not exist node_modules (
  echo Installiere Programmbausteine ... (nur beim ersten Mal)
  call npm install --no-audit --no-fund
)
if not exist client\dist\index.html (
  echo Baue die Oberflaeche ... (nur beim ersten Mal / nach Updates)
  call npm run build
)

start "" http://localhost:3000
node server\server.js
pause
