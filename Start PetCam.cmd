@echo off
rem Starts PetCam: the "Start PetCam" desktop shortcut runs this. Close the window to stop PetCam.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0start-session.ps1" -Plain %*
