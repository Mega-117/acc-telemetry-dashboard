@echo off
call npm --prefix nuxt/scripts/ranking-functions test
if errorlevel 1 exit /b 1
call npm --prefix nuxt/scripts/ranking-functions run backfill
exit /b %errorlevel%
