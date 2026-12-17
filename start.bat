@echo off
rem TRIPLE AI: open http://127.0.0.1:8721 . Press Ctrl+C in this window to stop.
cd /d "%~dp0"
set PYTHONIOENCODING=utf-8
set PY=python
where py >nul 2>nul && set PY=py -3
%PY% -c "import sys; sys.exit(sys.version_info < (3, 9))" 2>nul
if errorlevel 1 (
  echo Python 3.9 or newer is needed. Install it, then run start.bat again.
  echo https://www.python.org/downloads/
  pause
  exit /b 1
)
%PY% -m council3.server --port 8721 --open
pause
