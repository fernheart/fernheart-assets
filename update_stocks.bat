@echo off
chcp 65001 >nul
cd /d "%~dp0"
python tools\update_stocks.py
pause
