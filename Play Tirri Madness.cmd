@echo off
rem One-click launcher for Tirri Madness.
rem Starts Play-TirriMadness.ps1 hidden: it serves the game on 127.0.0.1 and
rem opens a chromeless fullscreen Edge/Chrome window, then cleans up on exit.
start "" powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File "%~dp0Play-TirriMadness.ps1" %*
