@echo off
rem Opens the Marvin Photos dashboard in your browser.
cd /d "%~dp0"
py -c "import PIL" 2>nul || (echo Setting up, one moment... & py -m pip install --quiet pillow)
start "" pyw "_dashboard\dashboard.py"
