@echo off
setlocal
call "C:\Program Files\Microsoft Visual Studio\18\Professional\VC\Auxiliary\Build\vcvars64.bat" || exit /b 1
cd /d "%~dp0"

echo [1/6] Building JS/CSS bundle...
node build.js || exit /b 1

echo [2/6] Compiling Kimerra.exe (Patch)...
rc.exe /nologo /fo dist\telecord.res res\telecord.rc || exit /b 1
cl.exe /nologo /O2 /MT /std:c++20 /EHsc /utf-8 /DUNICODE /D_UNICODE /Ires /Inative ^
  native\main.cpp native\audio_deafen.cpp native\call_window.cpp native\cdp_client.cpp native\hotkeys.cpp native\overlay.cpp native\stream_preview.cpp native\hd_stream.cpp native\updater.cpp ^
  dist\telecord.res /Fe:dist\Kimerra.exe /Fo:dist\ ^
  /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF /DELAYLOAD:MFPlat.dll delayimp.lib || exit /b 1

echo [3/6] Compiling Portable watchdog ytc_flush.exe...
cl.exe /nologo /O2 /MT /std:c++20 /EHsc /utf-8 /DUNICODE /D_UNICODE /Ires /Inative ^
  tools\ytc_flush.cpp ^
  /Fe:dist\ytc_flush.exe /Fo:dist\ytc_flush.obj ^
  /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF || exit /b 1

echo [4/6] Compiling Portable packager ytc_packer.exe...
cl.exe /nologo /O2 /MT /std:c++20 /EHsc /utf-8 /DUNICODE /D_UNICODE /Ires /Inative ^
  tools\ytc_packer.cpp ^
  /Fe:dist\ytc_packer.exe /Fo:dist\ytc_packer.obj ^
  /link /SUBSYSTEM:CONSOLE /OPT:REF /OPT:ICF || exit /b 1

echo [5/6] Compiling PortableStub.exe...
if exist dist\KimerraPortableStub.exe del /f /q dist\KimerraPortableStub.exe
if not exist dist\p_obj mkdir dist\p_obj
rc.exe /nologo /DYT_PORTABLE /fo dist\portable.res res\telecord.rc || exit /b 1
cl.exe /nologo /O2 /MT /std:c++20 /EHsc /utf-8 /DUNICODE /D_UNICODE /DYT_PORTABLE /Ires /Inative ^
  native\main.cpp native\audio_deafen.cpp native\call_window.cpp native\cdp_client.cpp native\hotkeys.cpp native\overlay.cpp native\stream_preview.cpp native\hd_stream.cpp native\updater.cpp native\portable.cpp ^
  dist\portable.res /Fe:dist\PortableStub.exe /Fo:dist\p_obj\ ^
  /link /SUBSYSTEM:WINDOWS /OPT:REF /OPT:ICF /DELAYLOAD:MFPlat.dll delayimp.lib || exit /b 1

echo [6/6] Packaging KimerraPortable.exe...
if exist "C:\Program Files\Yandex\YandexTelemost\YandexTelemost.exe" (
  set "RUNTIME_SRC=C:\Program Files\Yandex\YandexTelemost"
) else (
  set "RUNTIME_SRC=%~dp0runtime-cache"
)
dist\ytc_packer.exe dist\PortableStub.exe "%RUNTIME_SRC%" dist\KimerraPortable.exe || exit /b 1

echo ALL_BUILDS_OK
