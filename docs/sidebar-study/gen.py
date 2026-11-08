"""Writes variant-a.html and variant-b.html. Sample chats are made up; projects are the ones on MAIN-PC."""
import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))

def svg(body, cls="i"): return f'<svg class="{cls}" viewBox="0 0 24 24">{body}</svg>'
I = {
 "search": '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
 "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
 "board": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M8 7v7"/><path d="M12 7v4"/><path d="M16 7v9"/>',
 "auto": '<rect width="8" height="8" x="3" y="3" rx="2"/><path d="M7 11v4a2 2 0 0 0 2 2h4"/><rect width="8" height="8" x="13" y="13" rx="2"/>',
 "breeze": '<path d="M12.8 19.6A2 2 0 1 0 14 16H2"/><path d="M17.5 8a2.5 2.5 0 1 1 2 4H2"/><path d="M9.8 4.4A2 2 0 1 1 11 8H2"/>',
 "forest": '<path d="M10 10v.2A3 3 0 0 1 8.9 16H5a3 3 0 0 1-1-5.8V10a3 3 0 0 1 6 0Z"/><path d="M7 16v6"/><path d="M13 19v3"/><path d="M14 8a3 3 0 0 1 6 0v.2a3 3 0 0 1 .9 5.8H17"/>',
 "chats": '<path d="M14 9a2 2 0 0 1-2 2H6l-4 4V4a2 2 0 0 1 2-2h8a2 2 0 0 1 2 2z"/><path d="M18 9h2a2 2 0 0 1 2 2v11l-4-4h-6a2 2 0 0 1-2-2v-1"/>',
 "inbox": '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
 "gear": '<circle cx="12" cy="12" r="3"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
 "chev": '<path d="m9 18 6-6-6-6"/>',
 "collapse": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
 "send": '<path d="M5 12h14"/><path d="m13 6 6 6-6 6"/>',
 "file": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7z"/><path d="M14 2v5h5"/>',
 "more": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
}
def ib(name, on=False, badge=None, title=""):
    b = f'<span class="badge">{badge}</span>' if badge else ""
    return f'<button class="ib{" on" if on else ""}" title="{title}">{svg(I[name])}{b}</button>'
MARK = '<svg width="18" height="18" viewBox="0 0 24 24" aria-hidden="true"><path d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" fill="var(--accent-fill)"/><path d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" fill="var(--accent-fill)"/><path d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z" fill="var(--accent-text)"/><rect x="10.4" y="14.5" width="3.2" height="8" rx="1.2" fill="var(--done)"/></svg>'
def duck(c): return f'<svg class="duck" style="--c:{c}" viewBox="0 0 32 28"><ellipse class="b" cx="15" cy="18" rx="11" ry="7.5"/><circle class="h" cx="23" cy="10" r="5.5"/><path class="k" d="M27.5 9.5l4 1.5-4 1.5z"/><circle class="e" cx="24.5" cy="9" r=".9"/></svg>'

P = {"canopy": "#e2c05a", "two-pc": "#8cc4a4", "agent-rules": "#a3b8c8"}
# (title, project, state, right text, model, step)
CHATS = [
 ("Build the full app: five pages, charts, tree, lessons", "canopy", "busy", "1m 34s", "Opus 5.5", "Searched *.tsx"),
 ("The boss alert tests are flaky. Find out why", "canopy", "busy", "1m 14s", "Opus 5.5", "Read engine.py"),
 ("Sidebar redesign: pick a variant", "canopy", "wait", "2m", "Fable 5.1", "Waiting on you"),
 ("Release v0.3.17", "canopy", "done", "20m", "Opus 5.5", ""),
 ("Phone layout on the desktop pages", "canopy", "", "yesterday", "Opus 5.5", ""),
 ("Forest presence and context", "canopy", "", "yesterday", "Opus 5.5", ""),
 ("Hotspot script for the 3DS", "two-pc", "", "Mon", "Sonnet 5.5", ""),
 ("Signing key on STREAM-PC", "agent-rules", "", "Tue", "Opus 5.5", ""),
 ("Check why the Drop hotkey task is not firing", "", "busy", "0s", "Sonnet 5.5", "Thinking"),
 ("Demo live session", "", "", "now", "Opus 5.5", ""),
]

def head(t):
    return (f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title>'
            '<link rel="stylesheet" href="../../web/node_modules/@fontsource-variable/ibm-plex-sans/index.css">'
            '<link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="study.css"></head>'
            '<body><div class="field"></div><div class="app">')

def center():
    c = CHATS[0]
    return (f'<main class="main"><div class="tabbar"><span class="tab">{MARK}<span class="ellip">{c[0]}</span></span></div>'
            f'<div class="title"><span class="grow ellip">{c[0]}. Use the pipeline and run builders in parallel.</span>{ib("file")}{ib("more")}</div>'
            f'<div class="msgs"><div class="me">Build the full app: five pages, charts, tree, lessons. Use the pipeline and run builders in parallel.</div>'
            f'<div class="say">Reading APP-SPEC.md and the current web tree before I split the work by file ownership.</div>'
            f'<div class="steps"><div class="step">{svg(I["file"])}Read APP-SPEC.md<span class="time">2s</span></div><div class="step">{svg(I["search"])}Searched *.tsx<span class="time">1s</span></div></div>'
            f'<div class="working"><span class="dot busy"></span>Working</div></div>'
            f'<div class="cg-glass composer"><span class="grow">Message</span>{ib("send")}</div>'
            f'<div class="status">Opus 5.5<span class="grow"></span>Usage 42%</div></main>')

# Variant A, Shelf
def a_child(c, on=False):
    t, _, st, right, *_ = c
    dot = f'<span class="dot {st}"></span>' if st else ""
    tcls = "time wait" if st == "wait" else "time"
    bold = ' style="font-weight:var(--fw-semibold)"' if st == "wait" else ""
    return f'<div class="child{" on" if on else ""}">{dot}<span class="grow ellip"{bold}>{t}</span><span class="{tcls}">{right}</span></div>'

def a_group(name, rows, autos, open_=True):
    busy = sum(1 for r in rows if r[2] == "busy"); wait = sum(1 for r in rows if r[2] == "wait")
    counts = f'<span>{len(rows)}</span>'
    if busy: counts += f'<span class="dot busy"></span><span>{busy}</span>'
    if wait: counts += f'<span class="dot wait"></span><span>{wait}</span>'
    out = f'<div class="group"><div class="summary{"" if open_ else " closed"}">{svg(I["chev"], "i chev")}{duck(P[name])}<span class="grow ellip">{name}</span><span class="counts">{counts}</span></div>'
    if open_:
        out += "".join(a_child(r, on=(r is CHATS[0])) for r in rows)
        out += f'<div class="child sub">{svg(I["auto"])}<span class="grow">Automations</span><span class="time">{autos}</span></div>'
    return out + "</div>"

A = head("Variant A, Shelf") + '<nav class="nav aw-nav">'
A += f'<div class="head"><span class="brand">{MARK}Canopy</span>{ib("search", title="Search")}{ib("plus", title="New chat")}{ib("collapse", title="Collapse")}</div>'
A += f'<div class="pages">{ib("chats", on=True, title="Chats")}{ib("board", title="Board")}{ib("inbox", badge=3, title="Inbox")}{ib("auto", title="Automations")}{ib("breeze", title="Breeze")}{ib("forest", title="Forest")}</div>'
A += '<div class="scroll">'
A += f'<div class="lbl">Projects{ib("plus", title="New project")}</div>'
A += a_group("canopy", [c for c in CHATS if c[1] == "canopy"], 2)
A += a_group("two-pc", [c for c in CHATS if c[1] == "two-pc"], 0)
A += a_group("agent-rules", [c for c in CHATS if c[1] == "agent-rules"], 1, open_=False)
A += '<div class="lbl">Loose chats</div>' + "".join(a_child(c) for c in CHATS if c[1] == "")
A += '</div>'
A += f'<div class="foot"><span class="dot busy"></span><b>3 working</b><span class="dot wait"></span><b>1 needs you</b><span class="clock">08:02</span>{ib("gear", title="Settings")}</div>'
A += '</nav>' + center() + '</div></body></html>'

# Variant B, Ledger
def b_tile(c, on=False):
    t, proj, st, right, model, step = c
    dot = f'<span class="dot {st}"></span>' if st else '<span class="dot" style="background:transparent"></span>'
    tcls = "time wait" if st == "wait" else "time"
    meta = []
    if proj: meta.append(f'<span class="sw" style="--c:{P[proj]}"></span><span>{proj}</span>')
    else: meta.append('<span>No project</span>')
    meta.append(f'<span>· {model}</span>')
    if step: meta.append(f'<span>· {step}</span>')
    cls = "tile" + (" on" if on else "")
    return f'<div class="{cls}"><div class="l1">{dot}<span class="t ellip{" unread" if st == "wait" else ""}">{t}</span><span class="{tcls}">{right}</span></div><div class="l2">{"".join(meta)}</div></div>'

B = head("Variant B, Ledger") + '<nav class="nav aw-nav">'
B += f'<div class="head"><span class="brand">{MARK}Canopy</span>{ib("search", title="Search")}{ib("plus", title="New chat")}{ib("gear", title="Settings")}</div>'
B += f'<div class="seg"><button class="on">{svg(I["chats"])}Chats</button><button>{svg(I["board"])}Board</button><button>{svg(I["inbox"])}Inbox<span class="badge" style="position:static;margin-left:4px">3</span></button><button>{svg(I["more"])}More</button></div>'
B += '<div class="chips"><span class="chip on">All</span>' + "".join(f'<span class="chip"><span class="sw" style="--c:{c}"></span>{n}</span>' for n, c in P.items()) + '</div>'
B += '<div class="scroll">'
groups = [("Now", [c for c in CHATS if c[2] == "busy"]), ("Needs you", [c for c in CHATS if c[2] == "wait"]),
          ("Today", [c for c in CHATS if c[3] in ("20m", "now")]), ("Yesterday", [c for c in CHATS if c[3] == "yesterday"]),
          ("This week", [c for c in CHATS if c[3] in ("Mon", "Tue")])]
for name, rows in groups:
    B += f'<div class="lbl">{name}<span class="n">{len(rows)}</span></div>' + "".join(b_tile(r, on=(r is CHATS[0])) for r in rows)
B += '</div></nav>' + center() + '</div></body></html>'


# Variant C, Hub cards
def now_card(c):
    t, proj, st, right, model, step = c
    return (f'<div class="nowc{" wait" if st == "wait" else ""}"><div class="t">{t}</div>'
            f'<div class="m">{duck(P[proj]) if proj else ""}<span class="ellip">{step or model}</span><span class="time">{right}</span></div></div>')
def pcard(name, rows, autos, on_first=False, limit=3):
    busy = sum(1 for r in rows if r[2] == "busy"); wait = sum(1 for r in rows if r[2] == "wait")
    meta = f'{len(rows)} chats'
    if busy: meta += f' <span class="dot busy"></span> {busy} working'
    if wait: meta += f' <span class="dot wait"></span> {wait} needs you'
    meta += f' · {autos} automations'
    out = (f'<div class="pcard" style="--c:{P[name]}"><div class="art"></div><div class="pb"><span class="logo">{duck(P[name])}</span>'
           f'<span class="pn">{name}</span><span class="pa">{ib("plus", title="New chat")}</span><span class="pm">{meta}</span></div><div class="idx">')
    for i, r in enumerate(rows[:limit]):
        dot = f'<span class="dot {r[2]}"></span>' if r[2] else '<span class="dot" style="background:transparent"></span>'
        out += f'<div class="ix{" on" if on_first and i == 0 else ""}">{dot}<span class="grow ellip">{r[0]}</span><span class="time{" wait" if r[2]=="wait" else ""}">{r[3]}</span></div>'
    if len(rows) > limit: out += f'<div class="more">{len(rows) - limit} more</div>'
    return out + '</div></div>'

C = head("Variant C, Hub cards") + '<nav class="nav aw-nav">'
C += f'<div class="head"><span class="brand">{MARK}Canopy</span>{ib("plus", title="New chat")}{ib("collapse", title="Collapse")}</div>'
C += f'<div class="srch">{svg(I["search"])}<span>Search chats and pages</span><span class="k">Ctrl+K</span></div>'
tiles = [("chats", "Chats", "10", True, None), ("board", "Board", "7 cards", False, None), ("inbox", "Inbox", "3 new", False, 3), ("auto", "Automations", "3", False, None), ("breeze", "Breeze", "2 due", False, None), ("forest", "Forest", "4 online", False, None)]
C += '<div class="tiles">' + "".join(f'<div class="tile2{" on" if on else ""}">{svg(I[ic])}<b>{lab}</b><span>{n}</span>{f"<span class=badge>{bd}</span>" if bd else ""}</div>' for ic, lab, n, on, bd in tiles) + '</div>'
C += '<div class="scroll">'
C += f'<div class="lbl">Now<span class="n">3</span><span class="n" style="margin-left:auto">1 needs you</span></div>'
C += '<div class="now">' + "".join(now_card(c) for c in CHATS if c[2] == "busy") + '</div>'
C += '<div class="lbl">Projects' + ib("plus", title="New project") + '</div>'
C += pcard("canopy", [c for c in CHATS if c[1] == "canopy"], 2, on_first=True)
C += pcard("two-pc", [c for c in CHATS if c[1] == "two-pc"], 0)
C += pcard("agent-rules", [c for c in CHATS if c[1] == "agent-rules"], 1)
C += '<div class="lbl">Loose chats</div>' + "".join(a_child(c) for c in CHATS if c[1] == "")
C += '</div>'
C += f'<div class="foot"><span class="clock" style="margin-left:0">08:02</span><span class="grow"></span>{ib("gear", title="Settings")}</div>'
C += '</nav>' + center() + '</div></body></html>'

# Variant D, Desk
D = head("Variant D, Desk").replace('<div class="app">', '<div class="app rail">') + '<nav class="railc aw-nav">'
D += f'<button class="ib" title="Home">{MARK}</button>{ib("search", title="Search")}{ib("plus", title="New chat")}<span class="hr"></span>'
D += ib("chats", on=True, title="Chats") + ib("board", title="Board") + ib("inbox", badge=3, title="Inbox") + ib("auto", title="Automations") + ib("breeze", title="Breeze") + ib("forest", title="Forest") + '<span class="hr"></span>'
D += f'<span class="av" title="canopy">{duck(P["canopy"])}<span class="pip"></span></span><span class="av" title="two-pc">{duck(P["two-pc"])}</span><span class="av" title="agent-rules">{duck(P["agent-rules"])}</span>'
D += f'<span class="sp"></span>{ib("gear", title="Settings")}</nav>'
D += '<main class="desk"><div class="banner"></div>'
D += f'<div class="ph"><span style="width:56px;height:56px;display:grid;place-items:center;border-radius:var(--r-card);background:var(--raised);border:1px solid var(--glass-edge)">{MARK.replace("18", "32")}</span><div><h1>Canopy</h1><div class="sub">MAIN-PC · Friday 7 November · 3 working · 1 needs you · 10 chats</div></div><div class="acts">{ib("search")}{ib("plus")}</div></div>'
D += '<div class="deskbody">'
D += '<div class="h2">Now<span class="n">3</span></div><div class="nowrow">' + "".join(now_card(c) for c in CHATS if c[2] in ("busy", "wait")) + '</div>'
D += '<div class="h2">Projects<span class="n">3</span></div><div class="pgrid">'
D += pcard("canopy", [c for c in CHATS if c[1] == "canopy"], 2, on_first=True, limit=4) + pcard("two-pc", [c for c in CHATS if c[1] == "two-pc"], 0) + pcard("agent-rules", [c for c in CHATS if c[1] == "agent-rules"], 1)
D += '</div>'
D += '<div class="h2">Loose chats<span class="n">2</span></div><div class="pgrid"><div class="pcard" style="--c:var(--idle)"><div class="idx" style="padding-top:var(--space-1)">' + "".join(f'<div class="ix">{"<span class=\"dot busy\"></span>" if c[2] else "<span class=\"dot\" style=\"background:transparent\"></span>"}<span class="grow ellip">{c[0]}</span><span class="time">{c[3]}</span></div>' for c in CHATS if c[1] == "") + '</div></div></div>'
D += '</div><div class="deskfoot">Opus 5.5<span class="grow"></span>Usage 42%<span>08:02</span></div></main></div></body></html>'

open("variant-c.html", "w", encoding="utf-8").write(C)
open("variant-d.html", "w", encoding="utf-8").write(D)


# Variant E, the pick: C's page tiles over A's project fold groups
NAV_E = '<nav class="nav aw-nav">'
NAV_E += f'<div class="head"><span class="brand">{MARK}Canopy</span>{ib("search", title="Search")}{ib("plus", title="New chat")}{ib("collapse", title="Collapse")}</div>'
NAV_E += '<div class="tiles">' + "".join(f'<div class="tile2{" on" if on else ""}">{svg(I[ic])}<b>{lab}</b><span>{n}</span>{f"<span class=badge>{bd}</span>" if bd else ""}</div>' for ic, lab, n, on, bd in tiles) + '</div>'
NAV_E += '<div class="scroll">'
NAV_E += f'<div class="lbl">Projects{ib("plus", title="New project")}</div>'
NAV_E += a_group("canopy", [c for c in CHATS if c[1] == "canopy"], 2)
NAV_E += a_group("two-pc", [c for c in CHATS if c[1] == "two-pc"], 0)
NAV_E += a_group("agent-rules", [c for c in CHATS if c[1] == "agent-rules"], 1, open_=False)
NAV_E += '<div class="lbl">Loose chats</div>' + "".join(a_child(c) for c in CHATS if c[1] == "")
NAV_E += '</div>'
NAV_E += f'<div class="foot"><span class="dot busy"></span><b>3 working</b><span class="dot wait"></span><b>1 needs you</b><span class="clock">08:02</span>{ib("gear", title="Settings")}</div>'
NAV_E += '</nav>'
E = head("Variant E, pick") + NAV_E + center() + '</div></body></html>'
open("variant-e.html", "w", encoding="utf-8").write(E)

# Home variants beside the picked sidebar
import random
random.seed(7)
STATS = '<div class="stats"><div class="stat"><small>Working</small><strong>3</strong><span class="sub">2 on canopy, 1 loose</span></div><div class="stat wait"><small>Needs you</small><strong>1</strong><span class="sub">Sidebar redesign, 2 min</span></div><div class="stat"><small>Active today</small><strong>4h 12m</strong><span class="sub">agent time 9h 40m</span></div><div class="stat"><small>Chats finished</small><strong>7</strong><span class="sub">median first reply 41s</span></div></div>'
def usage_panel():
    labels = ["Sat", "Sun", "Mon", "Tue", "Wed", "Thu", "Fri"]
    vals = [(22, 8, 6, 0), (10, 4, 2, 0), (40, 12, 9, 3), (55, 10, 14, 6), (48, 16, 7, 4), (62, 14, 10, 8), (70, 18, 12, 9)]
    bars = "".join('<div class="bar">' + "".join(f'<i class="{k}" style="height:{v}%"></i>' for k, v in zip("fcso", reversed(vs))) + '</div>' for vs in vals)
    return (f'<div class="panel"><div class="h2">Usage, 7 days<span class="n">2.4M tokens</span><span class="more">input, output and cache, by model</span></div><div class="bars">{bars}</div>'
            f'<div class="axis">{"".join(f"<span>{l}</span>" for l in labels)}</div>'
            '<div class="legend"><span><i style="background:var(--model-opus)"></i>Opus 5.5</span><span><i style="background:var(--model-sonnet)"></i>Sonnet 5.5</span><span><i style="background:var(--model-codex)"></i>Codex</span><span><i style="background:var(--model-fable)"></i>Fable 5.1</span></div></div>')
def commits_panel():
    cells = "".join(f'<i style="--v:{random.choice([0,0,0,.15,.3,.5,.8,1])}"></i>' for _ in range(26 * 5))
    return f'<div class="panel"><div class="h2">Commits<span class="n">1,265</span><span class="more">canopy, two-pc, agent-rules</span></div><div class="heat">{cells}</div></div>'
def proj_cards():
    out = '<div class="pcards">'
    for name, col, n, last in [("canopy", P["canopy"], "6 chats · 1.9M tokens", "now"), ("two-pc", P["two-pc"], "1 chat · 120K tokens", "Mon"), ("agent-rules", P["agent-rules"], "1 chat · 80K tokens", "Tue"), ("Library Nook", "#b49be8", "3 chats · 310K tokens", "yesterday")]:
        spark = "".join(f'<i style="height:{random.randint(15,100)}%"></i>' for _ in range(14))
        out += (f'<div class="pcard" style="--c:{col}"><div class="art"></div><div class="pb"><span class="logo">{duck(col)}</span><span class="pn">{name}</span><span class="pa"><span class="time">{last}</span></span><span class="pm">{n}</span></div>'
                f'<div style="padding:0 var(--space-3) var(--space-3)"><div class="spark">{spark}</div></div></div>')
    return out + '</div>'
def recent_rows():
    out = '<div class="rows">'
    for c in CHATS[:7]:
        dot = f'<span class="dot {c[2]}"></span>' if c[2] else '<span class="dot" style="background:transparent"></span>'
        out += f'<div class="ix">{dot}<span class="grow ellip">{c[0]}</span><span class="meta">{c[1] or "no project"} · {c[3]}</span></div>'
    return out + '</div>'
def home_head(sub):
    return (f'<div class="banner"></div><div class="ph"><span style="width:52px;height:52px;display:grid;place-items:center;border-radius:var(--r-card);background:var(--raised);border:1px solid var(--glass-edge)">{MARK.replace("18", "30")}</span>'
            f'<div><h1>Good evening, Josh</h1><div class="sub">{sub}</div></div><div class="acts">{ib("search", title="Search")}{ib("plus", title="New chat")}{ib("more", title="Layout and edit")}</div></div>')

HA = head("Home A, Hub") + NAV_E + '<main class="home">' + home_head("Friday 7 November · MAIN-PC and STREAM-PC · 3 working · 1 needs you")
HA += '<div class="hbody">' + STATS
HA += '<div class="h2">Projects<span class="n">4</span><span class="more" style="margin-left:auto;text-transform:none;letter-spacing:0">by tokens, 7 days</span></div>' + proj_cards()
HA += '<div class="two"><div class="col">' + usage_panel() + commits_panel() + '</div><div class="col">'
HA += '<div class="panel"><div class="h2">Now<span class="n">3</span></div>' + "".join(now_card(c) for c in CHATS if c[2] in ("busy", "wait")) + '</div>'
HA += '<div class="panel"><div class="h2">Recent chats</div>' + recent_rows() + '</div></div></div>'
HA += '</div><div class="deskfoot">Opus 5.5<span class="grow"></span>Usage 42%<span>08:02</span></div></main></div></body></html>'

HB = head("Home B, Journal") + NAV_E + '<main class="home">' + home_head("Friday 7 November · the day so far")
HB += '<div class="hbody"><div class="two" style="grid-template-columns:minmax(0,1.4fr) minmax(320px,1fr)"><div class="col"><div class="panel" style="flex:1"><div class="h2">Today<span class="n">7 chats · 4h 12m active</span><span class="more">Activity, newest first</span></div><div class="day">'
events = [("08:02", "live", [("busy", "Build the full app: five pages, charts, tree, lessons", "Searched *.tsx · Opus 5.5 · 1m 34s"), ("busy", "The boss alert tests are flaky. Find out why", "Read engine.py · Opus 5.5 · 1m 14s"), ("busy", "Check why the Drop hotkey task is not firing", "Thinking · Sonnet 5.5")]),
          ("08:00", "", [("wait", "Sidebar redesign: pick a variant", "Waiting on you · Fable 5.1")]),
          ("07:40", "", [("done", "Release v0.3.17", "done · 23 min · $1.12"), ("done", "Demo live session", "done · 4 min")]),
          ("22:10", "", [("done", "Phone layout on the desktop pages", "done · 1h 50m · $4.80"), ("done", "Forest presence and context", "done · 2h 05m · $6.33")]),
          ("18:30", "", [("done", "Refactor: split large modules", "done · 3h 10m · $9.70")])]
for hr, live, evs in events:
    HB += f'<div class="hr{" live" if live else ""}">{hr}</div><div class="ev">' + "".join(f'<div class="e {st}"><span class="dot {st}"></span><span class="ellip">{tt}</span><span class="meta">{m}</span></div>' for st, tt, m in evs) + '</div>'
HB += '</div></div></div><div class="col">' + STATS.replace('class="stats"', 'class="stats" style="grid-template-columns:1fr 1fr"')
HB += '<div class="panel"><div class="h2">Usage, 7 days<span class="n">2.4M tokens</span></div><div class="ring"><div class="donut"><b>$31</b></div><div class="lg"><span><i style="background:var(--model-opus)"></i>Opus 5.5<b>58%</b></span><span><i style="background:var(--model-sonnet)"></i>Sonnet 5.5<b>16%</b></span><span><i style="background:var(--model-codex)"></i>Codex<b>16%</b></span><span><i style="background:var(--model-fable)"></i>Fable 5.1<b>10%</b></span></div></div></div>'
HB += '<div class="panel"><div class="h2">Projects<span class="n">4</span></div>' + proj_cards().replace('class="pcards"', 'class="pcards" style="grid-template-columns:1fr 1fr"') + '</div>'
HB += '</div></div></div><div class="deskfoot">Opus 5.5<span class="grow"></span>Usage 42%<span>08:02</span></div></main></div></body></html>'
open("variant-home-a.html", "w", encoding="utf-8").write(HA)
open("variant-home-b.html", "w", encoding="utf-8").write(HB)

# Home X, From above: the canopy seen from the top. Crowns are projects sized by 7-day tokens, leaves are chats.
import math
def crown(cx, cy, r, col, name, meta, chats, faint=False):
    out = f'<g style="--c:{col}"{" class=faint" if faint else ""}>'
    # two offset discs read as a tree crown from above
    out += f'<circle class="crown2" cx="{cx+r*0.18:.0f}" cy="{cy-r*0.12:.0f}" r="{r*1.08:.0f}"/><circle class="crown" cx="{cx}" cy="{cy}" r="{r}"/>'
    n = len(chats)
    for i, (title, st) in enumerate(chats):
        a = -math.pi / 2 + i * (2 * math.pi / max(n, 1)) + 0.35
        lx, ly = cx + math.cos(a) * r * 0.62, cy + math.sin(a) * r * 0.62
        deg = math.degrees(a) + 90
        if st == "busy":
            out += f'<circle class="bud-ring" cx="{lx:.0f}" cy="{ly:.0f}" r="9"/><circle class="bud" cx="{lx:.0f}" cy="{ly:.0f}" r="5"/>'
        elif st == "wait":
            out += f'<circle class="amber-ring" cx="{lx:.0f}" cy="{ly:.0f}" r="9"/><circle class="amber" cx="{lx:.0f}" cy="{ly:.0f}" r="5"/>'
        else:
            out += f'<ellipse class="leaf{" done" if st == "done" else ""}" cx="{lx:.0f}" cy="{ly:.0f}" rx="4" ry="8" transform="rotate({deg:.0f} {lx:.0f} {ly:.0f})"/>'
        # label the live ones
        if st in ("busy", "wait"):
            tx = lx + (14 if math.cos(a) >= 0 else -14); anchor = "start" if math.cos(a) >= 0 else "end"
            out += f'<text x="{tx:.0f}" y="{ly+4:.0f}" text-anchor="{anchor}">{title[:34]}{"…" if len(title) > 34 else ""}</text>'
    out += f'<text class="n" x="{cx}" y="{cy+r+22}" text-anchor="middle">{name}</text><text class="m" x="{cx}" y="{cy+r+38}" text-anchor="middle">{meta}</text></g>'
    return out

def home_x():
    W, H = 1340, 560
    svg = f'<svg viewBox="0 0 {W} {H}" preserveAspectRatio="xMidYMid meet">'
    svg += f'<text class="lbl" x="24" y="22">YOUR GROVE</text><text class="lbl" x="{W-24}" y="22" text-anchor="end">THE TEAM, FAINT UNTIL YOU HOVER</text>'
    svg += f'<line class="edge" x1="{W*0.66:.0f}" y1="36" x2="{W*0.66:.0f}" y2="{H-10}"/>'
    svg += crown(300, 270, 150, P["canopy"], "canopy", "6 chats · 1.9M tokens · 2 working · 1 needs you",
                 [("Build the full app: five pages, charts", "busy"), ("The boss alert tests are flaky", "busy"), ("Sidebar redesign: pick a variant", "wait"), ("Release v0.3.17", "done"), ("Phone layout on the desktop pages", "done"), ("Forest presence and context", "done")])
    svg += crown(620, 160, 62, P["two-pc"], "two-pc", "1 chat · 120K", [("Hotspot script for the 3DS", "done")])
    svg += crown(640, 400, 58, P["agent-rules"], "agent-rules", "1 chat · 80K", [("Signing key on STREAM-PC", "done")])
    svg += crown(790, 270, 80, "#b49be8", "Library Nook", "3 chats · 310K", [("Nook journal cleanup", "done"), ("Reading list", "done"), ("Index repair", "done")])
    # loose chats: a sapling with no crown
    svg += f'<g style="--c:{P["two-pc"]}"><circle class="bud-ring" cx="430" cy="540" r="9"/><circle class="bud" cx="430" cy="540" r="5"/><text x="444" y="544">Check why the Drop hotkey task is not firing</text><text class="m" x="444" y="560">loose · Sonnet 5.5 · 0s</text></g>'
    # the team, faint
    svg += crown(1010, 180, 70, "#8b8bf5", "Maya · invite flow", "2 working", [("Invite email copy", "busy"), ("Join page", "done")], faint=True)
    svg += crown(1180, 330, 64, "#e0a46a", "Dev · sync retry", "1 blocked", [("Backoff tests", "wait"), ("Postgres 17", "done")], faint=True)
    svg += crown(1030, 440, 52, "#d98fb0", "Sofia · onboarding doc", "idle", [("Q1 doc", "done")], faint=True)
    svg += '</svg>'
    return svg

HX = head("Home X, From above") + NAV_E + '<main class="home">'
HX += ('<div class="hero"><h1>Good evening, Josh</h1><div class="say-big"><b class="w">Two chats are working</b> on canopy and <b class="w">one</b> loose. '
       '<b class="a">Sidebar redesign has waited for you since 8:00.</b> <span class="q">Today you finished 7 chats in 4h 12m. Opus did 58% of 2.4M tokens.</span></div></div>')
HX += f'<div class="map">{home_x()}</div>'
HX += ('<div class="mapfoot"><span><i class="dot busy"></i>working</span><span><i class="dot wait"></i>needs you</span><span><i class="dot done"></i>done today</span><span>crown size is tokens, 7 days</span>'
       + ib("more", title="Layout and edit") + '</div>')
HX += '<div class="strip"><small>Today</small><div class="hrs">' + "".join(f'<i style="height:{h}%" class="{"now" if i == 20 else ""}"></i>' for i, h in enumerate([0,0,0,0,0,0,0,10,35,60,40,55,20,0,30,70,85,45,30,20,100,0,0,0])) + '</div></div>'
HX += '<div class="deskfoot">Opus 5.5<span class="grow"></span>Usage 42%<span>08:02</span></div></main></div></body></html>'
open("variant-home-x.html", "w", encoding="utf-8").write(HX)

# Home Y, Briefing: the app talks. Every sentence is a fact with a link.
def chip(txt, cls="", dot=True):
    d = f'<span class="dot {"busy" if cls == "w" else "wait" if cls == "a" else "done"}"></span>' if dot else ""
    return f'<span class="chip2 {cls}">{d}{txt}</span>'
HY = head("Home Y, Briefing") + NAV_E + '<main class="home"><div class="banner" style="height:110px"></div>'
HY += '<div class="brief" style="margin-top:-70px;position:relative">'
HY += '<div class="date">Friday 7 November · 20:02 · MAIN-PC and STREAM-PC</div><h1>Good evening, Josh.</h1>'
HY += f'<p>Two chats are working on canopy right now: {chip("Build the full app", "w")} and {chip("The boss alert tests are flaky", "w")}. A third, {chip("Check why the Drop hotkey task is not firing", "w")}, has no project yet.</p>'
HY += f'<p>{chip("Sidebar redesign", "a")} has been waiting for you since 8:00. <span class="act">Reply</span></p>'
HY += f'<p>Today you finished seven chats in 4 hours 12 minutes of active time. {chip("Release v0.3.17", "d")} shipped 20 minutes ago. Opus did 58 percent of the 2.4 million tokens this week, and canopy took most of them.</p>'
HY += '<p class="q" style="color:var(--text-2);font-size:17px">On the team: Maya has two chats working on the invite flow. Dev is blocked on sync retry since 17:40. Sofia is idle.</p>'
HY += '<div class="lede">Every sentence here is a live fact. Click a chat to open it. The numbers come from the same facts API as Usage.</div></div>'
HY += '<div class="belowfold">'
HY += '<div class="panel"><div class="h2">Usage, 7 days<span class="n">2.4M</span></div><div class="mini">' + "".join(f'<i style="height:{h}%" class="{c}"></i>' for h, c in [(30,""),(14,""),(55,"s"),(70,""),(62,""),(84,""),(100,"")]) + '</div><div class="axis" style="grid-template-columns:repeat(7,1fr)"><span>Sat</span><span>Sun</span><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span></div></div>'
HY += '<div class="panel"><div class="h2">Projects this week</div>' + proj_cards().replace('class="pcards"', 'class="pcards" style="grid-template-columns:1fr 1fr;gap:var(--space-2)"').replace('<div class="art"></div>', '') + '</div>'
HY += ('<div class="panel"><div class="h2">The team<span class="n">4 online</span></div><div class="people">'
       '<span class="person" style="--c:#8cc4a4"><i>J</i>Josh<small>3 working</small></span><span class="person" style="--c:#8b8bf5"><i>M</i>Maya<small>2 working</small></span>'
       '<span class="person" style="--c:#e0a46a"><i>D</i>Dev<small>blocked</small></span><span class="person" style="--c:#d98fb0"><i>S</i>Sofia<small>idle</small></span></div>'
       '<div class="h2" style="margin-top:var(--space-3)">Plans<span class="n">9</span></div><div class="rows"><div class="ix"><span class="dot busy"></span><span class="grow ellip">Ship Forest to the team</span><span class="meta">Josh · doing</span></div><div class="ix"><span class="dot busy"></span><span class="grow ellip">Ship the invite flow</span><span class="meta">Maya · doing</span></div><div class="ix"><span class="dot wait"></span><span class="grow ellip">Migrate to Postgres 17</span><span class="meta">Dev · blocked</span></div></div></div>')
HY += '</div><div class="deskfoot">Opus 5.5<span class="grow"></span>Usage 42%<span>08:02</span></div></main></div></body></html>'
open("variant-home-y.html", "w", encoding="utf-8").write(HY)



open("variant-a.html", "w", encoding="utf-8").write(A)
open("variant-b.html", "w", encoding="utf-8").write(B)
print("wrote variants a b c d e home-a home-b home-x home-y")
