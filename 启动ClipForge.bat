@echo off
chcp 65001 >nul
setlocal
title ClipForge Studio - 浏览器版引擎

set "CLIPFORGE_ROOT=D:\antigravity\ClipForge"
set "CLIPFORGE_PORT=3210"
set "CLIPFORGE_CLIENT_DIST=%CLIPFORGE_ROOT%\app\client\dist"
set "CLIPFORGE_FFMPEG_DIR=%CLIPFORGE_ROOT%\engine\ffmpeg"
set "TEMP=%CLIPFORGE_ROOT%\data\cache\temp"
set "TMP=%CLIPFORGE_ROOT%\data\cache\temp"
if not exist "%TEMP%" mkdir "%TEMP%" >nul 2>&1

echo ========================================================
echo   ClipForge Studio 浏览器版引擎 (工作区模式)
echo   数据与缓存目录: %CLIPFORGE_ROOT%\data
echo ========================================================
echo.

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo [ClipForge] 检测到引擎已在运行，正在打开浏览器...
    start "" "http://127.0.0.1:3210"
    timeout /t 2 >nul
    exit /b 0
)

echo [ClipForge] 正在启动本地剪辑引擎 (http://127.0.0.1:3210) ...
echo [提示] 剪辑期间请勿关闭此窗口；用完直接关闭即可退出。
echo.

start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 350; try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:3210'; break } } catch {} }"

node "%CLIPFORGE_ROOT%\app\server\index.mjs"
if not %ERRORLEVEL%==0 (
    echo.
    echo [错误] 引擎异常退出（代码 %ERRORLEVEL%），按任意键关闭窗口...
    pause >nul
)
