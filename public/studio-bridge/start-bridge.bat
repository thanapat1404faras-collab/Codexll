@echo off
setlocal
cd /d "%~dp0"
where node >nul 2>nul
if %errorlevel%==0 (
  echo Starting Roblox AI Studio Flow bridge with Node.js...
  node bridge.mjs
  goto :eof
)
echo Node.js was not found. Falling back to PowerShell...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-bridge.ps1"
pause
