@echo off
rem Starts the overnight Canopy loop in this window. See CANOPY-NIGHT.md.
cd /d "%~dp0.."
"%USERPROFILE%\.local\bin\claude.exe" --model claude-opus-5-5 --permission-mode bypassPermissions "/loop Read CANOPY-NIGHT.md and run the next slice. Keep going until 07:00 on 2026-11-02, then write the morning handoff it describes."
echo Claude exited with %errorlevel%. Press any key to close.
pause >nul
