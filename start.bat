@echo off
setlocal
rem ============================================================
rem  Arathi Basin 3D - one-click local server
rem  ----------------------------------------------------------
rem  The 3D build uses ES modules, which browsers refuse to load
rem  from file:// . The page therefore has to be served over http.
rem
rem  This script finds a runtime on its own, in this order:
rem    1. Node.js  (PATH / Program Files / nvm / bundled with WorkBuddy)
rem    2. Python 3 (py launcher or python on PATH)
rem    3. PowerShell fallback server (serve.ps1, always available)
rem  So a machine without Node.js installed still works.
rem
rem  Usage:  start.bat        -> http://127.0.0.1:8123/
rem          start.bat 8080   -> http://127.0.0.1:8080/
rem ============================================================
cd /d "%~dp0"

set "PORT=8123"
if not "%~1"=="" set "PORT=%~1"
set "PF86=%ProgramFiles(x86)%"
set "NODE="

rem ---- 1a. node already on PATH ----
where node >nul 2>nul
if not errorlevel 1 for /f "delims=" %%P in ('where node') do if not defined NODE set "NODE=%%P"

rem ---- 1b. common install locations ----
if not defined NODE if exist "%ProgramFiles%\nodejs\node.exe" set "NODE=%ProgramFiles%\nodejs\node.exe"
if not defined NODE if exist "%PF86%\nodejs\node.exe" set "NODE=%PF86%\nodejs\node.exe"
if not defined NODE if exist "%LOCALAPPDATA%\Programs\nodejs\node.exe" set "NODE=%LOCALAPPDATA%\Programs\nodejs\node.exe"
if not defined NODE if exist "%APPDATA%\nvm" for /d %%D in ("%APPDATA%\nvm\v*") do if exist "%%D\node.exe" set "NODE=%%D\node.exe"

rem ---- 1c. Node.js bundled with WorkBuddy (no system install needed) ----
if not defined NODE if exist "%USERPROFILE%\.workbuddy\binaries\node\versions" for /d %%D in ("%USERPROFILE%\.workbuddy\binaries\node\versions\*") do if exist "%%D\node.exe" set "NODE=%%D\node.exe"

rem ---- port already serving? then just open the browser ----
netstat -ano | findstr ":%PORT% " | findstr "LISTENING" >nul 2>nul
if not errorlevel 1 (
  echo  Port %PORT% is already serving.
  goto open_browser
)

if defined NODE goto run_node

rem ---- 2. python fallback ----
where py >nul 2>nul
if not errorlevel 1 goto run_py
where python >nul 2>nul
if not errorlevel 1 goto run_python

rem ---- 3. powershell fallback ----
if exist "%~dp0serve.ps1" goto run_ps

echo.
echo  [ERROR] No runtime found to host the local server.
echo  Install Node.js: https://nodejs.org/  (or Python 3), then run start.bat again.
echo.
pause
exit /b 1

:run_node
for %%D in ("%NODE%") do set "PATH=%%~dpD;%PATH%"
echo  Node.js : %NODE%
echo  Serving : http://127.0.0.1:%PORT%/
start "Arathi Basin Server" /min cmd /c "node serve.js %PORT% || pause"
goto wait_ready

:run_py
echo  Python  : py -3
start "Arathi Basin Server" /min cmd /c "py -3 -m http.server %PORT% --bind 127.0.0.1 || pause"
goto wait_ready

:run_python
echo  Python  : python
start "Arathi Basin Server" /min cmd /c "python -m http.server %PORT% --bind 127.0.0.1 || pause"
goto wait_ready

:run_ps
echo  Node.js and Python not found, using the built-in PowerShell server.
start "Arathi Basin Server" /min powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0serve.ps1" -Port %PORT%
goto wait_ready

:wait_ready
ping -n 3 127.0.0.1 >nul

:open_browser
if "%AB_NO_BROWSER%"=="1" (
  echo  Server started in a minimized window. Close it to stop.
  exit /b 0
)
start "" "http://127.0.0.1:%PORT%/"
echo.
echo  Browser opened. The server runs in the minimized "Arathi Basin Server" window.
echo  Close that window to stop the server.
ping -n 4 127.0.0.1 >nul
exit /b 0
