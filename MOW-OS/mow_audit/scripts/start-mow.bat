@echo off
title MOW OS — MEALS ON WHEELS
echo ============================================
echo   Starting MOW OS (MEALS ON WHEELS)
echo ============================================
cd /d "%~dp0\.."
if not exist node_modules (
  echo Installing dependencies...
  call npm install
)
echo Building frontend bundle...
call npm run build
echo Starting MOW OS server on http://localhost:3000 ...
start "" http://localhost:3000
call npm run start
pause
