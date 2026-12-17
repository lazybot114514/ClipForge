@echo off
setlocal EnableDelayedExpansion
title ClipForge Studio - Browser Engine

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

rem Smart D-drive-first data root resolution (matches ClipForge.exe)
for %%I in ("%APP_DIR%\..\..") do set "GRANDPARENT=%%~fI"
if exist "%GRANDPARENT%\engine\ffmpeg\ffmpeg.exe" (
    set "CLIPFORGE_ROOT=%GRANDPARENT%"
) else (
    set "DRIVE=%APP_DIR:~0,2%"
    if /I not "!DRIVE!"=="C:" (
        set "CLIPFORGE_ROOT=%APP_DIR%"
    ) else if exist "D:\" (
        set "CLIPFORGE_ROOT=D:\ClipForgeData"
    ) else (
        set "CLIPFORGE_ROOT=%APP_DIR%\ClipForgeData"
    )
)

set "CLIPFORGE_PORT=3210"
set "CLIPFORGE_CLIENT_DIST=%APP_DIR%\resources\client\dist"
set "CLIPFORGE_FFMPEG_DIR=%APP_DIR%\resources\engine\ffmpeg"
set "TEMP=%CLIPFORGE_ROOT%\data\cache\temp"
set "TMP=%CLIPFORGE_ROOT%\data\cache\temp"
if not exist "%TEMP%" mkdir "%TEMP%" >nul 2>&1

echo ========================================================
echo   ClipForge Studio - Browser Mode Launcher
echo   Data Root : %CLIPFORGE_ROOT%\data
echo   FFmpeg Dir: %CLIPFORGE_FFMPEG_DIR%
echo   URL       : http://127.0.0.1:3210
echo ========================================================
echo.

rem Check if ClipForge engine is already listening on port 3210
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo [ClipForge] Engine is already running. Opening browser...
    if not "%CLIPFORGE_NO_OPEN%"=="1" start "" "http://127.0.0.1:3210"
    timeout /t 2 >nul
    exit /b 0
)

rem Prefer system Node.js (trusted on corporate PCs for live microphone voiceover)
where node >nul 2>&1
if not %ERRORLEVEL%==0 (
    echo [ClipForge] System Node.js not found. Falling back to ClipForge.exe...
    start "" "%APP_DIR%\ClipForge.exe"
    timeout /t 3 >nul
    exit /b 0
)

echo [ClipForge] Starting local engine on http://127.0.0.1:3210 ...
echo [ClipForge] Keep this window open while editing. Close it to stop.
echo.

if not "%CLIPFORGE_NO_OPEN%"=="1" (
    start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 350; try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:3210'; break } } catch {} }"
)

if exist "%APP_DIR%\resources\server\server.cjs" (
    node "%APP_DIR%\resources\server\server.cjs"
) else (
    node "%APP_DIR%\resources\server\index.mjs"
)
if not %ERRORLEVEL%==0 (
    echo.
    echo [ClipForge] Engine exited with code %ERRORLEVEL%. Press any key to close...
    pause >nul
)
