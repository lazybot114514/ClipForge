@echo off
title ClipForge Studio Engine
cd /d D:\antigravity\ClipForge\app
echo [ClipForge] Starting local studio engine on http://127.0.0.1:3210 ...
start "" http://127.0.0.1:3210
node server/index.mjs
pause
