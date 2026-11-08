# Follow-ups found during the structure refactor

Each one changes behavior or process, so the refactor lane left it alone.

- tools/mono-migrate.mjs: a one-time MonoCode move run by hand; nothing imports it. Delete it once no machine needs the migration.
- server/breeze.mjs saves `breeze.json` with a plain temp-file rename. `writeAtomic` would add the Windows rename retry (EPERM, EACCES, EBUSY) the other stores have. Same for remoteAgents.mjs `writePrivate`, which also needs mode 0600 kept.
- CI runs only the loop.yaml gate on windows-latest. The 678 web unit tests and the macOS server tests run nowhere in CI. A web test step and a macos-latest gate job would catch both.
- e2e on main fails 20 tests, 13 of them not on the handoff's known list (chatlist:40, contextmenu:37, dashboard:371, project-automations:49, project-page:81, qol:130, six in tabs.spec, updates-signin:76). 75 more do not run because a serial describe stops at its first failure. See baseline.md.
- web/src/security-web.test.mjs fails 2 on main: mascot/Duck.tsx sets innerHTML.
- server/platform.mjs reads the home folder once at import; `obsidianConfig()` and `monocodeDb()` now use that value, where the old copies called `os.homedir()` on every call. Every other platform path already worked this way and nothing changes HOME at run time, so the refactor kept it. Reading it per call would be the change if that ever matters.
