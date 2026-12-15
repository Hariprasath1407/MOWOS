@echo off
title MOW OS — Thermal Printer Bridge
echo ====================================================
echo   MEALS ON WHEELS - MOW OS Printer Bridge v2.0
echo   Auto-Discovery + 58mm/80mm Windows USB ESC/POS
echo ====================================================
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo ERROR: Node.js is not installed. Install Node.js 18+ from https://nodejs.org
  pause
  exit /b 1
)
node server.js
pause
