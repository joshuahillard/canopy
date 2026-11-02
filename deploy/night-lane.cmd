@echo off
rem Starts one overnight Canopy lane: night-lane.cmd board|dash|qol. See CANOPY-NIGHT.md.
cd /d "%USERPROFILE%\Documents\Personal\agent-watch-lanes\%1"
title Canopy Night lane %1
"%USERPROFILE%\.local\bin\claude.exe" --model claude-opus-5-5 --permission-mode bypassPermissions "/loop Read NIGHT-LANE-%1.md and CANOPY-NIGHT.md, then run the next slice of your lane. Keep going until 06:30 on 2026-11-02, then write a summary of your lane at the bottom of NIGHT-LANE-%1.md, mark the last READY commit, push and stop."
echo Claude exited with %errorlevel%. Press any key to close.
pause >nul
