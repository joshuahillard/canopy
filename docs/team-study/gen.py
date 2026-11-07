import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
sym = '<svg width="0" height="0" style="position:absolute"><symbol id="canopy" viewBox="0 0 24 24"><path style="fill:color-mix(in srgb,var(--c) 70%,#000)" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z"/><path style="fill:color-mix(in srgb,var(--c) 70%,#000)" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z"/><path style="fill:var(--c)" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"/><rect style="fill:color-mix(in srgb,var(--c) 45%,#fff)" x="10.4" y="14.5" width="3.2" height="8" rx="1.2"/></symbol></svg>'
def canopy(c, sz=24): return f'<svg class="canopy" style="--c:{c};width:{sz}px;height:{sz}px"><use href="#canopy"/></svg>'
def ic(p, on=False): return f'<button class="ib{" on" if on else ""}"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS = '<path d="M8 3v10M3 8h10"/>'
SRCH = '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'
SET = '<circle cx="8" cy="8" r="2.2"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2"/>'
TEAM = '<circle cx="6" cy="6" r="2.2"/><circle cx="11.5" cy="7" r="1.7"/><path d="M2 13c0-2.5 1.8-4 4-4s4 1.5 4 4M10.5 10c2 0 3.5 1 3.5 3"/>'
CHAT = '<path d="M3 3h10v7H8l-3 3v-3H3z"/>'
CLOSE = '<path d="M4 4l8 8M12 4l-8 8"/>'
M = [("Maya Chen", "owner", "#8cc4a4", [("busy", "Rewrite the invite flow", "Edit", "Billing app"), ("busy", "Triage overnight alerts", "Bash", "Ops")]),
     ("Dev Patel", "admin", "#e0a46a", [("busy", "Add retry to the sync job", "Edit", "Sync service"), ("wait", "Run the Postgres 17 migration", "Bash", "Sync service")]),
     ("Sofia Alvarez", "member", "#a3b8c8", [("busy", "Draft the Q1 onboarding doc", "Write", "Docs")]),
     ("Tom Okafor", "member", "#b49be8", [("busy", "Sketch the usage dashboard", "Read", "Billing app")]),
     ("Lena Fischer", "viewer", "#d98fb0", [])]
P = [("Ship the invite flow", "doing", "Maya", 4, "Billing app"), ("Retry and backoff for sync", "doing", "Dev", 2, "Sync service"),
     ("Q1 onboarding doc", "doing", "Sofia", 1, "Docs"), ("Migrate to Postgres 17", "blocked", "Dev", 6, "Sync service"),
     ("Weekly alert digest", "planned", "Maya", 0, "Ops"), ("Usage dashboard", "planned", "Tom", 3, "Billing app"),
     ("Offline mode for the mobile app", "idea", "Tom", 5, "Mobile"), ("Rotate API keys", "done", "Maya", 2, "Ops")]
ST = ["idea", "planned", "doing", "blocked", "done"]
NAG = sum(len(m[3]) for m in M)
def cm(n): return f'<span class="t-quiet">{n} comment{"s" if n != 1 else ""}</span>'
def agent(a):
    st, t, tool, proj = a
    return f'<div class="agent"><span class="dot {st}"></span><div class="grow"><div class="t-body ellip">{t}</div><div class="t-quiet">{proj} · {tool} · {"needs approval" if st == "wait" else "running"}</div></div></div>'
def person(m):
    n, role, col, ag = m
    sub = f'{role.capitalize()} · {len(ag)} agent{"s" if len(ag) != 1 else ""} running' if ag else f'{role.capitalize()} · away, last seen 2 h ago'
    h = f'<div class="ph">{canopy(col, 28)}<div class="grow"><div class="t-title">{n}</div><div class="t-meta">{sub}</div></div><span class="dot {"busy" if ag else ""}"></span></div>'
    body = ''.join(agent(a) for a in ag) or '<div class="t-meta">No agents running</div>'
    return f'<div class="cg-glass card person">{h}<div class="tree">{body}</div></div>'
def plan(p):
    t, s, o, c, proj = p
    return f'<div class="plan"><span class="dot {s}"></span><div class="grow"><div class="t-body ellip">{t}</div><div class="t-quiet">{proj} · {o}</div></div>{cm(c)}</div>'
def rail(): return f'<nav class="rail">{canopy("#8cc4a4", 28)}{ic(CHAT)}{ic(SRCH)}{ic(TEAM, True)}{ic(SET)}</nav>'
def head(sub):
    return (f'<div class="head">{canopy("#8cc4a4", 28)}<div class="grow"><div class="t-page">Northwind Labs</div><div class="t-meta">{sub}</div></div>'
            f'<span class="chip"><span class="dot busy"></span>{len(M)} members, {NAG} agents running</span>{ic(SRCH)}'
            '<button class="chip" style="height:2rem;cursor:pointer" onclick="document.body.classList.add(\'open\')">Team settings</button></div>')
def sheet():
    mem = ''.join(f'<div class="mrow">{canopy(m[2], 20)}<span class="t-body grow">{m[0]}</span><span class="chip">{m[1]}</span></div>' for m in M)
    return ('<div class="scrim" onclick="document.body.classList.remove(\'open\')"></div><aside class="cg-glass sheet">'
            f'<div class="mrow"><span class="t-title grow">Team settings</span>{ic(CLOSE)}</div>'
            '<div class="lbl">Instructions every agent loads</div><div class="box">Use TypeScript strict mode. Open a plan before starting work that touches billing. Ask in the plan comments before changing a shared API.</div>'
            f'<div class="mrow"><div class="lbl grow">Invites</div>{ic(PLUS)}</div>'
            '<div class="mrow"><span class="chip">member</span><span class="t-body grow">NW-4F7Q-2K9D</span><span class="t-quiet">6 days left, 1 use</span></div>'
            '<div class="mrow"><span class="chip">viewer</span><span class="t-body grow">NW-8M2X-5T1B</span><span class="t-quiet">2 days left, 1 use</span></div>'
            f'<div class="lbl">Members</div>{mem}</aside>')
def page(title, css, inner, sub):
    return (f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{title}</title><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="study.css"><style>{css}</style></head>'
            f'<body><div class="field"></div>{sym}<div class="app">{rail()}<div class="main">{head(sub)}{inner}</div></div>{sheet()}<script>if(location.hash==="#sheet")document.body.classList.add("open")</script></body></html>')

# A: Grove. People as trees on the left, plans grouped by status on the right.
groups = ''
for s in ST:
    items = [p for p in P if p[1] == s]
    groups += f'<div class="lbl" style="display:flex;gap:.5rem;align-items:center;margin-top:.5rem"><span class="dot {s}"></span>{s} · {len(items)}</div>' + ''.join(plan(p) for p in items)
A = page("Team Variant A Grove", '.col-l{width:46%;display:flex;flex-direction:column;gap:.75rem;overflow:hidden}.col-r{flex:1;min-width:0;display:flex;flex-direction:column;gap:.5rem;overflow:hidden}',
         f'<div class="body"><section class="col-l"><div class="lbl">Working now</div>{"".join(person(m) for m in M)}</section><section class="col-r"><div class="lbl">Team plans · {len(P)}</div>{groups}</section></div>',
         "Each person and their agents on the left, plans grouped by status on the right")

# B: Layers. Presence strip across the top, plans as five status lanes below.
def pcard(m):
    n, role, col, ag = m
    lines = ''.join(f'<div class="agent"><span class="dot {a[0]}"></span><div class="t-meta ellip grow">{a[1]}</div></div>' for a in ag) or '<div class="t-meta">Away, no agents</div>'
    return f'<div class="cg-glass card" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:.5rem"><div class="ph">{canopy(col, 28)}<div class="grow"><div class="t-title ellip">{n}</div><div class="t-quiet">{role.capitalize()} · {len(ag)} running</div></div></div>{lines}</div>'
lanes = ''
for s in ST:
    items = [p for p in P if p[1] == s]
    lanes += f'<div class="cg-glass card lane"><div class="lbl" style="display:flex;gap:.5rem;align-items:center"><span class="dot {s}"></span>{s} · {len(items)}</div>' + ''.join(f'<div class="plan" style="flex-direction:column;align-items:stretch;gap:.25rem"><div class="t-body">{p[0]}</div><div style="display:flex"><span class="t-quiet grow">{p[2]} · {p[4]}</span>{cm(p[3])}</div></div>' for p in items) + '</div>'
B = page("Team Variant B Layers", '.stack{flex:1;min-height:0;padding:1.5rem;display:flex;flex-direction:column;gap:1rem}.strip{display:flex;gap:.75rem}.lanes{flex:1;min-height:0;display:flex;gap:.75rem}.lane{flex:1;min-width:0;display:flex;flex-direction:column;gap:.5rem;padding:.75rem;overflow:hidden}',
         f'<div class="stack"><div class="lbl">Working now</div><div class="strip">{"".join(pcard(m) for m in M)}</div><div class="lbl">Team plans · {len(P)}</div><div class="lanes">{lanes}</div></div>',
         "Presence strip on top, plans in five status lanes below")
open('variant-a.html', 'w', encoding='utf-8').write(A)
open('variant-b.html', 'w', encoding='utf-8').write(B)
