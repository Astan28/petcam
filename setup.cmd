@echo off
rem Sets PetCam up on this laptop (safe to run again). The execution policy is bypassed for this run only.
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0setup.ps1"
