@echo off
title MOW OS — Install Printer Bridge Auto-Start
echo ========================================================
echo   Installing MOW OS Printer Bridge Windows Auto-Start
echo ========================================================
cd /d "%~dp0"

set "BRIDGE_DIR=%~dp0"
set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\MOW_OS_Printer_Bridge.vbs"

where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is required on PATH before enabling auto-start.
  pause
  exit /b 1
)

(
  echo Set WshShell = CreateObject("WScript.Shell"^)
  echo WshShell.CurrentDirectory = "%BRIDGE_DIR%"
  echo WshShell.Run "node ""%BRIDGE_DIR%server.js""", 0, False
) > "%VBS_PATH%"

echo.
echo [OK] Startup launcher created at:
echo      "%VBS_PATH%"
echo.
echo Attempting to register Scheduled Task at user logon (non-admin friendly)...
schtasks /Create /TN "MOW_OS_Printer_Bridge" /TR "wscript.exe \"%VBS_PATH%\"" /SC ONLOGON /F >nul 2>nul
if errorlevel 1 (
  echo [INFO] Scheduled Task skipped ^(standard user permission^); Windows Startup folder launcher is active.
) else (
  echo [OK] Scheduled Task "MOW_OS_Printer_Bridge" registered for automatic logon startup.
)

echo.
echo Starting MOW OS Printer Bridge in background now...
start "" wscript.exe "%VBS_PATH%"
echo Done! MOW OS POS will discover your printer automatically.
pause
