@echo off
title MOW OS — Uninstall Printer Bridge Auto-Start
echo Removing MOW OS Printer Bridge Windows auto-start...

set "STARTUP_DIR=%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup"
set "VBS_PATH=%STARTUP_DIR%\MOW_OS_Printer_Bridge.vbs"

if exist "%VBS_PATH%" del /F /Q "%VBS_PATH%"
schtasks /Delete /TN "MOW_OS_Printer_Bridge" /F >nul 2>nul

echo Auto-start entries removed.
pause
