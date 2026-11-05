import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
sym = '<svg width="0" height="0" style="position:absolute"><symbol id="canopy" viewBox="0 0 24 24"><path style="fill:color-mix(in srgb,var(--c) 70%,#000)" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z"/><path style="fill:color-mix(in srgb,var(--c) 70%,#000)" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z"/><path style="fill:var(--c)" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"/><rect style="fill:color-mix(in srgb,var(--c) 45%,#fff)" x="10.4" y="14.5" width="3.2" height="8" rx="1.2"/></symbol></svg>'
def canopy(c, sz=24): return f'<svg class="canopy" style="--c:{c};width:{sz}px;height:{sz}px"><use href="#canopy"/></svg>'
def ic(p): return f'<button class="ib"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS = '<path d="M8 3v10M3 8h10"/>'
SRCH = '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'
SEND = '<path d="M3 8h10M9 4l4 4-4 4"/>'
SET = '<circle cx="8" cy="8" r="2.2"/><path d="M8 2v2M8 12v2M2 8h2M12 8h2"/>'
SPRIG = '<svg class="sprig" viewBox="0 0 16 16"><path d="M8 14V6M8 9C5 9 3.5 7.5 3.5 5 6 5 8 6.5 8 9ZM8 7c0-2.5 1.5-4 4.5-4 0 2.5-1.5 4-4.5 4Z"/></svg>'
SEED = '<svg class="sprig" viewBox="0 0 16 16"><path d="M8 14V8M8 8C5 8 4 6.5 4 4.5 6.5 4.5 8 6 8 8Z"/></svg>'
C = [("Desk", "#8cc4a4", "Triage the inbox and plan the day", "busy", "Running now", "7:00 tomorrow"),
     ("Ledger", "#e0a46a", "Reconcile spend and flag odd charges", "idle", "Idle", "Fri 9:00"),
     ("Watch", "#a3b8c8", "Check services and report drift", "wait", "Needs you", "in 20 min"),
     ("Build", "#b49be8", "Run the nightly build and tests", "idle", "Idle", "2:00 am"),
     ("Editor", "#d98fb0", "Proof drafts in the review folder", "idle", "Idle", "Mon 8:30")]
def chat(name, col):
    run1 = '<div class="cg-glass run"><div class="run-h"><span class="dot busy"></span><span class="t-title">Morning run</span><span class="chip">habit</span><span class="grow"></span><span class="t-meta">today 7:00</span></div><ul><li>Sorted 24 messages, 3 need a reply</li><li>Drafted the day plan in Notes</li></ul></div>'
    run2 = '<div class="cg-glass run"><div class="run-h"><span class="dot"></span><span class="t-title">Evening run</span><span class="chip">habit</span><span class="grow"></span><span class="t-meta">yesterday 18:00</span></div><ul><li>Archived 11 read threads</li></ul></div>'
    return (f'<div class="main"><div class="head">{canopy(col,28)}<div class="grow"><div class="t-title">{name}</div><div class="t-meta">One ongoing chat, habit runs inline</div></div>'
            f'<span class="chip"><span class="dot busy"></span>Running now</span>{ic(SRCH)}{ic(SET)}</div>'
            f'<div class="scroll"><div class="msgs">{run1}<div class="me">Move the dentist reply to the top of tomorrow.</div>'
            f'<div class="say">Done. The reply is first on tomorrow\'s plan, and the 7:00 run will skip it so it is not drafted twice.</div>{run2}</div></div>'
            f'<div class="cg-glass composer"><span>Message {name}</span>{ic(SEND)}</div></div>')
def head(t): return f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="study.css">'
def canopyrow(n, col, job, st, lab, nxt, on=False):
    return (f'<div class="row{" on" if on else ""}" style="min-height:3.5rem;align-items:flex-start;padding:.5rem">{canopy(col,28)}<div class="grow">'
            f'<div class="t-title" style="display:flex;gap:.5rem;align-items:center">{n}<span class="dot {st}"></span></div>'
            f'<div class="t-meta" style="overflow:hidden;text-overflow:ellipsis">{job}</div><div class="t-quiet">{lab} · next {nxt}</div></div></div>')

A = head("Variant A Grove") + '''<style>
.aw-nav{width:21rem;display:flex;flex-direction:column;padding:.5rem;overflow:hidden}
.tree{margin-left:1.25rem;padding-left:.5rem;border-left:1px solid var(--glass-edge)}
.sprig{width:var(--icon);height:var(--icon);flex:none;fill:none;stroke:var(--accent-text);stroke-width:1.6;stroke-linecap:round;stroke-linejoin:round}
</style></head><body><div class="field"></div>''' + sym + '<div class="app"><nav class="aw-nav"><div style="display:flex;align-items:center;gap:.5rem;height:3rem;padding:0 .25rem">' + canopy("#8cc4a4", 24) + '<span class="t-title grow" style="font-size:var(--fs-page)">Canopy</span>' + ic(SRCH) + ic(PLUS) + '</div><div class="lbl">Canopies</div>'
A += canopyrow(*C[0], on=True)
A += '<div class="tree"><div class="row"><span class="n">Morning run</span><span class="grow"></span><span class="t-quiet">7:00</span></div><div class="row"><span class="n">Evening run</span><span class="grow"></span><span class="t-quiet">18:00</span></div></div>'
for c in C[1:]: A += canopyrow(*c)
A += f'<div class="lbl">Projects</div><div class="row">{SPRIG}<span class="n">Home lab</span></div><div class="tree"><div class="row"><span class="n">Plan the network</span></div><div class="row"><span class="n">Fix the printer</span></div></div><div class="row">{SPRIG}<span class="n">Garden notes</span></div><div class="tree"><div class="empty">{SEED}No chats yet. Plant one.</div></div></nav>' + chat("Desk", "#8cc4a4") + '</div></body></html>'

B = head("Variant B Canopy layers") + '''<style>
.aw-nav{width:4.5rem;display:flex;flex-direction:column;align-items:center;gap:.5rem;padding:.75rem 0}
.aw-list{width:21rem;display:flex;flex-direction:column;overflow:hidden}
.strip{display:flex;gap:.5rem;padding:.75rem;border-bottom:1px solid var(--glass-edge)}
.cc{flex:1;min-width:0;display:flex;flex-direction:column;align-items:center;gap:.25rem;padding:.5rem .25rem;border-radius:var(--r-card);border:1px solid var(--glass-edge);background:var(--glass-fill)}
.cc.on{background:var(--glass-fill-hover);border-color:color-mix(in srgb,var(--accent-text) 50%,var(--glass-edge))}
.cc .t-meta{color:var(--text-primary)}
.tile{padding:.75rem;border-radius:var(--r-card);border:1px solid var(--glass-edge);background:var(--glass-fill);margin:.25rem .75rem}
</style></head><body><div class="field"></div>''' + sym + '<div class="app"><nav class="aw-nav">' + canopy("#8cc4a4", 28) + ic(SRCH) + ic(PLUS) + ic(SET) + '</nav><aside class="aw-list"><div class="head"><span class="t-title grow" style="font-size:var(--fs-page)">Canopies</span>' + ic(PLUS) + '</div><div class="strip">'
for i, c in enumerate(C):
    B += f'<div class="cc{" on" if i==0 else ""}">{canopy(c[1],28)}<span class="t-meta">{c[0]}</span><span class="dot {c[3]}"></span></div>'
B += '</div><div class="lbl">Desk, next run 7:00 tomorrow</div><div class="tile"><div class="t-title">Desk</div><div class="t-meta">Triage the inbox and plan the day</div><div class="t-quiet">Running now</div></div><div class="lbl">Chats</div>'
for t, m in [("Plan the network", "Home lab · 2 min ago"), ("Fix the printer", "Home lab · 1 h ago"), ("Seed order", "Garden notes · yesterday"), ("Trip ideas", "No project · Mon")]:
    B += f'<div class="tile"><div class="t-title">{t}</div><div class="t-quiet">{m}</div></div>'
B += '</aside>' + chat("Desk", "#8cc4a4") + '</div></body></html>'
open('variant-a.html', 'w', encoding='utf-8').write(A)
open('variant-b.html', 'w', encoding='utf-8').write(B)
