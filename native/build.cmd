@echo off
setlocal
cd /d "%~dp0"
set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
if not exist "%VSWHERE%" goto missing
for /f "usebackq delims=" %%i in (`"%VSWHERE%" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VSROOT=%%i"
if not defined VSROOT goto missing
call "%VSROOT%\VC\Auxiliary\Build\vcvars64.bat" >nul || exit /b 1
cl /nologo /std:c++20 /EHsc /O1 /MT /W3 /utf-8 /bigobj DuckiesHelper.cpp /link /OPT:REF /OPT:ICF windowsapp.lib ole32.lib crypt32.lib
exit /b %errorlevel%

:missing
echo Install Visual Studio Build Tools with Desktop development with C++ and the Windows SDK. 1>&2
exit /b 1
