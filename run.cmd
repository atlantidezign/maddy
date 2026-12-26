@echo off
rem Starts Maddy in development mode (hot reload).
setlocal
title Maddy - run
cd /d "%~dp0"
call npm run tauri dev
if %errorlevel% neq 0 (
  echo.
  echo Maddy dev ended with an error: see the messages above.
  pause
  exit /b 1
)
