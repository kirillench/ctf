@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>&1 || (echo Install Node.js 22 or 24 and run start.cmd again. & pause & exit /b 1)
set "HOST=127.0.0.1"
set "PORT=8787"
set "FLAG="
echo Open http://127.0.0.1:8787/ when the server is ready. Press Ctrl+C to stop.
node --env-file=.env server/server.mjs
if errorlevel 1 pause
