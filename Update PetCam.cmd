@echo off
rem Updates PetCam to the latest version: the "Update PetCam" desktop shortcut runs this.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0update.ps1"
