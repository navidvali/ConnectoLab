@echo off
cd /d "%~dp0"
where py >nul 2>nul
if errorlevel 1 (
  python run.py --choose
) else (
  py -3 run.py --choose
)
if errorlevel 1 pause
