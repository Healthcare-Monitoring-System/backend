@echo off
cd /d "%~dp0"
git add -A
git commit -m "feat: Add Zod input validation and database security"
git log --oneline -1
pause
