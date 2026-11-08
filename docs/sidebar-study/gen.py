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

open("variant-a.html", "w", encoding="utf-8").write(A)
open("variant-b.html", "w", encoding="utf-8").write(B)
print("wrote variants a b c d")
