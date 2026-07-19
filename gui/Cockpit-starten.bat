@echo off
chcp 65001 >nul
title Schreibsystem-Cockpit
cd /d "%~dp0"

echo.
echo   Schreibsystem-Cockpit wird gestartet ...
echo.

REM 1) Ist Node.js da?
where node >nul 2>nul
if errorlevel 1 (
  echo   Node.js wurde nicht gefunden.
  echo   Bitte einmalig installieren von:  https://nodejs.org  ^(Version 20 oder neuer^)
  echo   Danach dieses Fenster schliessen und die Datei erneut doppelklicken.
  echo.
  pause
  exit /b 1
)

REM 1b) Ist die Node.js-Version aktuell genug (>=20)?
node -e "process.exit(parseInt(process.versions.node.split('.')[0], 10) < 20 ? 1 : 0)"
if errorlevel 1 (
  echo   Node.js wurde nicht gefunden.
  echo   Bitte einmalig installieren von:  https://nodejs.org  ^(Version 20 oder neuer^)
  echo   Danach dieses Fenster schliessen und die Datei erneut doppelklicken.
  echo.
  pause
  exit /b 1
)

REM 2) Beim ersten Mal die Bausteine holen (dauert einen Moment)
if not exist "node_modules" (
  echo   Erster Start: hole die noetigen Bausteine ^(einmalig, kann eine Minute dauern^) ...
  call npm install --no-audit --no-fund
  if errorlevel 1 (
    echo.
    echo   Das Holen der Bausteine ist fehlgeschlagen. Bitte die Internetverbindung pruefen
    echo   und die Datei erneut doppelklicken.
    echo.
    pause
    exit /b 1
  )
)

REM 3) Browser oeffnen (der Server meldet sich gleich darunter)
start "" "http://localhost:4173"

echo.
echo   Das Cockpit oeffnet sich im Browser.  Falls nicht, oeffne selbst:
echo       http://localhost:4173
echo.
echo   Dieses Fenster bitte GEOEFFNET LASSEN, solange du arbeitest.
echo   Zum Beenden das Fenster schliessen.
echo.

REM 4) Server starten (laeuft, bis das Fenster geschlossen wird)
node server\index.mjs

echo.
echo   Das Cockpit wurde beendet.
pause
