@echo off
setlocal
cd /d "%~dp0backend"
if "%FOCUSMIRROR_TOKEN%"=="" (
  echo Paste your FocusMirror session token below. It stays in this terminal only.
  set /p FOCUSMIRROR_TOKEN=Token: 
)
python -m pip install -r requirements.txt
python desktop_agent.py
pause
