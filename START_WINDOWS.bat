@echo off
setlocal
cd /d "%~dp0"
chcp 65001 >nul

echo ----------------------------------------
echo LeadRescue - Local launcher
echo ----------------------------------------

if not exist ".venv\Scripts\python.exe" (
    echo Creating Python environment...
    py -3 -m venv .venv
    if errorlevel 1 goto error
)

call ".venv\Scripts\activate.bat"
if errorlevel 1 goto error

echo Installing/checking dependencies...
python -m pip install -r requirements.txt
if errorlevel 1 goto error

echo Starting LeadRescue...
python scripts\run_local.py
if errorlevel 1 goto error

goto finish
:error
echo.
echo Launch failed. Read the error lines above.
echo Verify Python 3.12+ and Internet access for first-time installation.
:finish
echo.
pause
