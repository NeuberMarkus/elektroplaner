@echo off
setlocal
title Elektroplaner aktualisieren

rem Diese Datei kann selbst Teil des Updates sein - deshalb aus einer Kopie heraus arbeiten
if "%~1"=="lauf" goto :start
copy /y "%~f0" "%TEMP%\elektroplaner-aktualisieren.bat" >nul
"%TEMP%\elektroplaner-aktualisieren.bat" lauf "%~dp0."

:start
cd /d "%~2"
set "PATH=%LOCALAPPDATA%\Programs\node-v26.13.1-win-x64;%LOCALAPPDATA%\Programs\Git\cmd;%PATH%"

where node >nul 2>nul
if errorlevel 1 goto :kein_programm
where git >nul 2>nul
if errorlevel 1 goto :kein_programm

netstat -ano | findstr /r /c:":3000 .*LISTENING" /c:":3000 .*ABH" >nul
if not errorlevel 1 goto :laeuft_noch

echo Suche nach Aenderungen auf GitHub ...
git fetch origin main
if errorlevel 1 goto :kein_netz

set "ALT="
set "NEU="
set "GEBAUT="
for /f %%i in ('git rev-parse HEAD') do set "ALT=%%i"
for /f %%i in ('git rev-parse origin/main') do set "NEU=%%i"
if exist client\dist\stand.txt set /p GEBAUT=<client\dist\stand.txt
if "%ALT%"=="%NEU%" if "%GEBAUT%"=="%NEU%" goto :aktuell
if "%ALT%"=="%NEU%" goto :bauen

if not exist daten\elektroplaner.db goto :uebernehmen
echo Sichere die Datenbank ...
node server\backup.js vor-update
if errorlevel 1 goto :sicherungsfehler

:uebernehmen
echo Uebernehme die Aenderungen ...
git merge --ff-only origin/main
if errorlevel 1 goto :eigene_aenderungen

:bauen
echo Pruefe Programmbausteine ...
call npm install --no-audit --no-fund
if errorlevel 1 goto :baufehler
echo Baue die Oberflaeche ...
call npm run build
if errorlevel 1 goto :baufehler
>client\dist\stand.txt git rev-parse HEAD

echo.
echo Fertig. Der Elektroplaner kann jetzt gestartet werden.
goto :ende

:aktuell
echo.
echo Der Elektroplaner ist schon auf dem neuesten Stand.
goto :ende

:laeuft_noch
echo Der Elektroplaner laeuft noch. Bitte zuerst sein schwarzes Fenster
echo schliessen und diese Datei dann noch einmal starten.
goto :ende

:kein_netz
echo.
echo GitHub ist nicht erreichbar. Bitte Internet pruefen. Es wurde nichts geaendert.
goto :ende

:sicherungsfehler
echo.
echo Die Sicherung ist fehlgeschlagen. Es wurde nichts geaendert. Bitte Claude fragen.
goto :ende

:eigene_aenderungen
echo.
echo Auf diesem PC gibt es eigene Aenderungen, die nicht zu GitHub passen.
echo Es wurde nichts ueberschrieben. Bitte Claude fragen.
goto :ende

:baufehler
echo.
echo Beim Bauen ist ein Fehler aufgetreten. Die Daten sind nicht betroffen.
echo Bitte Claude fragen und die Meldungen aus diesem Fenster mitschicken.
goto :ende

:kein_programm
echo Node.js oder Git wurde nicht gefunden. Bitte Claude fragen.

:ende
echo.
pause
