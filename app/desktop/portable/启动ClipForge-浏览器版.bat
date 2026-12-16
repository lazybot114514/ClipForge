@echo off
chcp 65001 >nul
setlocal EnableDelayedExpansion
title ClipForge Studio - 浏览器版引擎

set "APP_DIR=%~dp0"
if "%APP_DIR:~-1%"=="\" set "APP_DIR=%APP_DIR:~0,-1%"

rem 智能解析数据存储目录（与桌面版逻辑一致：默认零 C 盘占用）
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
echo   ClipForge Studio 浏览器版启动器
echo   数据与缓存目录: %CLIPFORGE_ROOT%\data
echo   内置 FFmpeg 目录: %CLIPFORGE_FFMPEG_DIR%
echo ========================================================
echo.

rem 检查端口是否已有 ClipForge 引擎在运行
powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }" >nul 2>&1
if %ERRORLEVEL%==0 (
    echo [ClipForge] 检测到本地引擎已在运行，正在打开浏览器...
    start "" "http://127.0.0.1:3210"
    timeout /t 2 >nul
    exit /b 0
)

rem 优先使用系统 Node.js（在公司电脑企业安全软件环境下可正常调用麦克风配音）
where node >nul 2>&1
if not %ERRORLEVEL%==0 (
    echo [提示] 当前电脑未安装系统 Node.js，将自动为您启动免安装桌面版 ClipForge.exe ...
    echo        （如需在公司安全管控环境下使用麦克风配音，安装 Node.js LTS 后再双击本脚本即可）
    echo.
    start "" "%APP_DIR%\ClipForge.exe"
    timeout /t 3 >nul
    exit /b 0
)

echo [ClipForge] 正在启动本地剪辑引擎 (http://127.0.0.1:3210) ...
echo [提示] 剪辑期间请勿关闭本黑色窗口；用完直接关闭本窗口即可完全退出。
echo.

rem 后台等待服务就绪后自动打开默认浏览器
start "" /b powershell -NoProfile -WindowStyle Hidden -Command "for ($i=0; $i -lt 30; $i++) { Start-Sleep -Milliseconds 350; try { $r = Invoke-WebRequest -UseBasicParsing 'http://127.0.0.1:3210/api/health' -TimeoutSec 1; if ($r.StatusCode -eq 200) { Start-Process 'http://127.0.0.1:3210'; break } } catch {} }"

node "%APP_DIR%\resources\server\index.mjs"
if not %ERRORLEVEL%==0 (
    echo.
    echo [错误] 引擎异常退出（代码 %ERRORLEVEL%），按任意键关闭窗口...
    pause >nul
)
