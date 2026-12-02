@echo off
rem acode-connect for Windows: use another Agent Code window from this terminal (needs Node.js 22+).
node "%~dp0..\src\remote\client.js" %*
