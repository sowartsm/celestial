@echo off
setlocal
cd /d "%~dp0"
echo OPTIONAL SECOND READER
echo.
echo This downloads RapidOCR, ONNX Runtime, dependencies and recognition models.
echo It uses a separate Python environment in support\engine.
echo Close the Esper Lens window before continuing. No personal snips are used.
echo.
choice /C YN /M "Install the optional reader"
if errorlevel 2 exit /b
if not exist "support\second_reader.py" goto failed
where py.exe >nul 2>&1
if errorlevel 1 goto plain
py -3 -m venv "support\engine"
if not errorlevel 1 goto setup
:plain
python -m venv "support\engine"
if errorlevel 1 goto failed
:setup
set "PYTHON=%~dp0support\engine\Scripts\python.exe"
"%PYTHON%" -m pip install --disable-pip-version-check --prefer-binary "rapidocr>=3.4,<4" "onnxruntime>=1.17,<2"
if errorlevel 1 goto failed
"%PYTHON%" -E -s "support\second_reader.py"
if errorlevel 1 goto failed
echo.
echo Ready. Use EsperLens.exe to launch with both engines.
pause
exit /b
:failed
echo.
echo The optional reader could not be installed. The basic app still works.
echo You can keep using EsperLens.exe. See Readme.txt for troubleshooting.
pause
exit /b 1
