@echo off
title Polaris
cd /d "%~dp0"
set "DSH_NODE=%USERPROFILE%\.dsh\dsh-runtimes\dsh-primary-runtime\dependencies\node\bin\node.exe"
if exist "%DSH_NODE%" (
  "%DSH_NODE%" scripts\launch.js %*
) else (
  node scripts\launch.js %*
)
if errorlevel 1 pause
