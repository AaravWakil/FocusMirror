@echo off
start "FocusMirror Backend" cmd /k call "%~dp0start_backend.bat"
start "FocusMirror Frontend" cmd /k call "%~dp0start_frontend.bat"
echo Wait for both windows to finish starting, then open http://localhost:8443
