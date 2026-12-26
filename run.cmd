@echo off
setlocal
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0daily.ps1"
exit /b %ERRORLEVEL%
