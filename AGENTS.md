# Canopy agent notes

- Before any UI work, read DESIGN.md and follow it. A surface without the web/src/ui kit and glass classes fails review.
- To match MonoCode, read ~/Documents/Personal/monocode-ref first to learn its behavior, write that behavior as a spec, and build from the spec. Never copy its code, prompts or text into Canopy; Canopy's code is all Josh's. The surface (layout, look, wording) comes from DESIGN.md, not MonoCode.
- When a Canopy surface ports a MonoCode feature, the brief lists every section and control of the matching MonoCode file and the build ships all of them (or names each one skipped and why) before it is shown to Josh (C-34).
- Development runs on a dev server from the lane worktree: `env -u CANOPY_DATA -u CANOPY_SESSIONS -u CANOPY_CONFIG -u CANOPY_STANDALONE CANOPY_DATA_ROOT=<scratch> PORT=8792 node server/server.mjs`. A chat inside Canopy inherits those four variables, which point at the installed app's real folders and win over `CANOPY_DATA_ROOT`. Never use 8790, which belongs to the installed release. No machine runs the server from a checkout.
