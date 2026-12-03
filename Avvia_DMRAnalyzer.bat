@echo off
cd /d "%~dp0"
where py >nul 2>nul
if %errorlevel% equ 0 (
    py -3 -m dmranalyzer
) else (
    python -m dmranalyzer
)
if errorlevel 1 pause
