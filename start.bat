@echo off
cd /d "%~dp0"
taskkill /f /im electron.exe >nul 2>&1
call npm start
pause
