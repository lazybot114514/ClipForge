@echo off
setlocal
title ClipForge Studio - Browser Engine

set "CLIPFORGE_ROOT=D:\antigravity\ClipForge"
set "CLIPFORGE_PORT=3210"
set "CLIPFORGE_CLIENT_DIST=%CLIPFORGE_ROOT%\app\client\dist"
set "CLIPFORGE_FFMPEG_DIR=%CLIPFORGE_ROOT%\engine\ffmpeg"
set "TEMP=%CLIPFORGE_ROOT%\data\cache\temp"
set "TMP=%CLIPFORGE_ROOT%\data\cache\temp"
if not exist "%TEMP%" mkdir "%TEMP%" >nul 2>&1

echo ========================================================
echo   ClipForge Studio - Workspace Browser Launcher
echo   Data Root : %CLIPFORGE_ROOT%\data
echo   URL       : http://127.0.0.1:3210
echo ========================================================
echo.

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo [ClipForge] Engine is already running. Opening browser...
    if not "%CLIPFORGE_NO_OPEN%"=="1" start "" "http://127.0.0.1:3210"
    timeout /t 2 >nul
    exit /b 0
)

echo [ClipForge] Starting local engine on http://127.0.0.1:3210 ...
echo [ClipForge] Keep this window open while editing. Close it to stop.
echo.

if not "%CLIPFORGE_NO_OPEN%"=="1" (
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 350; try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:3210'; break } } catch {} }"
)

node "%CLIPFORGE_ROOT%\app\server\index.mjs"
if not %ERRORLEVEL%==0 (
    echo.
    echo [ClipForge] Engine exited with code %ERRORLEVEL%. Press any key to close...
    pause >nul
)
