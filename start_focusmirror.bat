@echo off
setlocal
cd /d "%~dp0"

echo Starting FocusMirror backend and frontend...
start "FocusMirror Backend" cmd /k "cd /d ""%~dp0backend"" && if not exist .venv python -m venv .venv && call .venv\Scripts\activate && python -m pip install --upgrade pip && pip install -r requirements.txt && python -m uvicorn main:app --reload --host 127.0.0.1 --port 8000"
timeout /t 3 /nobreak >nul
start "FocusMirror Frontend" cmd /k "cd /d ""%~dp0frontend"" && npm install && npm run dev"
echo.
echo Two terminal windows have been opened.
echo Wait for both servers, then open http://localhost:8443.
echo Keep both terminal windows open while using FocusMirror.
endlocal
