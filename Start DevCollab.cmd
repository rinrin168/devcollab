@echo off
title DevCollab
cd /d "%~dp0"
where node >nul 2>nul
if errorlevel 1 (
  echo DevCollab needs Node.js 24 or newer. Get it from https://nodejs.org, then open this file again.
  pause
  exit /b 1
)
node server\server.js --open
if errorlevel 1 pause
