@echo off
setlocal
cd /d "%~dp0"
set "RUNTIME="
if exist "%ProgramFiles%\nodejs\node.exe" set "RUNTIME=%ProgramFiles%\nodejs\node.exe"
if not defined RUNTIME for /f "delims=" %%N in ('where.exe node.exe 2^>nul') do if not defined RUNTIME set "RUNTIME=%%N"
if not defined RUNTIME for /f "delims=" %%N in ('powershell.exe -NoProfile -Command "(Get-AppxPackage -Name OpenAI.CodexPrimaryRuntime).InstallLocation"') do if exist "%%N\dependencies\node\bin\node.exe" set "RUNTIME=%%N\dependencies\node\bin\node.exe"
if not defined RUNTIME goto offline
"%RUNTIME%" -e "process.exit(Number(process.versions.node.split('.')[0]) >= 22 ? 0 : 1)" || goto offline
echo Keep this window open while using Aetherforge. Press Ctrl+C to stop.
"%RUNTIME%" studio\start.mjs
if errorlevel 1 goto offline
exit /b
:offline
echo Opening portable mode without the local bridge.
start "" "%~dp0public\Aetherforge.html"

