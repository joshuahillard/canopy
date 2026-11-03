# Canopy security report, 2026-11-03

Branch security-hardening, from canopy-night 365e0fd. Already in base: bff1372, a110363, efdee11.
Attacks ran against a scratch server on 127.0.0.1:8804 (data under %TEMP%/canopy-night-sec). Live 8790 untouched.
Tests: root npm test 347 pass, 1 skipped (7b); web security tests 9 pass; web build pass; no src-tauri change.

## Server and API
| Check | Result | Evidence |
|---|---|---|
| Token on every route from non-local | PASS | test 1; /healthz returns only {ok}; hook token refused on /api |
| Loopback trust via proxy (audit 19) | FIXED | 0366c4c; forwarded headers need token (HTTP and WS); a header-stripping proxy still looks local |
| CSRF on state-changing routes | FIXED | 14d69d2; cross-site Origin non-GET 403 everywhere |
| Cookie flags (audit 20) | PASS | HttpOnly, SameSite=Strict; no Secure on purpose (plain HTTP LAN) |
| Token in URL | PASS | 303 swaps ?token= for the cookie |
| /api/files traversal | PASS | only folders a chat runs in |
| /api/files?cwd=%00, relative cwd | FIXED | bc47ac9; 400 not 500 |
| /api/fs/dirs null byte | PASS | 400; browses any absolute folder for the token holder by design |
| claude option injection (audit 15) | FIXED | 2776fbb; plugin id and MCP name cannot start with a dash |
| cursor-agent option injection (audit 23) | FIXED | 87f4e84; -- before prompt, real cursor-agent run checked |
| codex option injection | FIXED | b7f4997; resume id word chars; prompt on stdin |
| claude argv | PASS | prompt on stdin; model and mode validated |
| gh argv | PASS | request values only after --head/--repo, execFile, no shell |
| shell:true | PASS | only connectors/cli.mjs with fixed args |
| MCP add as RCE | OPEN by design | token already starts chats that run commands; test 9 |
| Body cap | PASS | 1 MB, 413 |
| WS frame cap (audit 4) | OPEN-owned-by-other-lane | server-night; enable test 7b after merge |
| CSP | PASS | no unsafe-eval, no script unsafe-inline, object-src and base-uri none |

## Desktop shell and updates
| Check | Result | Evidence |
|---|---|---|
| Tauri capabilities and IPC | PASS | remote gets window permissions only; only command is retry |
| Updater signature | PASS | minisign pubkey present |
| Updater insecure transport (audit 20) | OPEN-low | endpoint is the http LAN server; signature is the control |
| Shell CSP null | OPEN-low | remote page gets the server CSP |
| LaunchAgent plist escaping (audit 16) | FIXED | dc00635; needs a Mac run |
| Secrets folder mode | FIXED | 1359e98; 0700, files 0600; Windows ACL unchecked |
| Secrets in repo and history | PASS | 734 commits, no key patterns; tracked-file scan test |
| Secrets in logs | PASS | only `auth.mjs link` prints the link, on request |

## Web client
| Check | Result | Evidence |
|---|---|---|
| Markdown XSS | PASS | React elements, raw HTML and images as text; safeHref tests (83f7d0c) |
| Tool output, titles, notes, terminal | PASS | text nodes, xterm canvas; innerHTML allowlist test |
| Outbound links | PASS | noopener on all _blank and window.open |
| localStorage | PASS | no token or secret keys; token is an HttpOnly cookie |

## Counts
PASS 22, FIXED 9, OPEN 4. No high-severity OPEN.

## Not checked
Mac run of install.sh and 0700 mode; Windows secrets ACL; headless browser pass.
