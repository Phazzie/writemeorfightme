@echo off
cd /d "%~dp0"
where node >NUL 2>NUL || (echo Node.js is not installed. Get it from https://nodejs.org and run this again. & pause & exit /b 1)
node probe\probe.mjs
pause
