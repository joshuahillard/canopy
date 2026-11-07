import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
def ic(p): return f'<button class="ib"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS='<path d="M8 3v10M3 8h10"/>'; SRCH='<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'; SEND='<path d="M3 8h10M9 4l4 4-4 4"/>'
FOLD='<svg class="fi" viewBox="0 0 16 16"><path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/></svg>'
FILE='<svg class="fi" viewBox="0 0 16 16"><path d="M4 2h5l3 3v9H4zM9 2v3h3"/></svg>'
CHATS=[("Fix sidebar fold jitter","busy","2 min ago","Claude"),("Project page study","wait","just now","Claude"),("Release notes for v0.3.11","","1 h ago","Codex"),("Token check failing on CI","","yesterday","Cursor")]
AUTO=[("Nightly build and tests","busy","Running now","next 2:00 am"),("Mirror to work repo","","Passed 6:02","next Fri 6:00"),("Weekly dependency audit","wait","Needs you: 2 advisories","next Mon 8:30")]
CARDS=[("Project page route","In progress"),("Archive panel keyboard nav","Review"),("Shot tool for e2e","Backlog")]
FILES=[("AGENTS.md","1.2 KB"),("DESIGN.md","3.3 KB"),("loop.yaml","0.9 KB"),("release-notes/","12 files"),("server/","84 files"),("web/","310 files")]
def dot(s): return f'<span class="dot {s}"></span>'
def chats(): return ''.join(f'<div class="row">{dot(s)}<span class="n grow">{t}</span><span class="t-quiet">{m}</span></div>' for t,s,m,_ in CHATS)
def autos(): return ''.join(f'<div class="item">{dot(s)}<div class="grow"><div class="t-title">{n}</div><div class="t-meta">{r}</div></div><span class="t-quiet">{x}</span></div>' for n,s,r,x in AUTO)
def board(): return ''.join(f'<div class="item card"><div class="grow"><div class="t-title">{t}</div></div><span class="chip">{c}</span></div>' for t,c in CARDS)
def files(): return ''.join(f'<div class="row">{FOLD if n.endswith("/") else FILE}<span class="n grow">{n}</span><span class="t-quiet">{s}</span></div>' for n,s in FILES)
def side(tree):
    s='<nav class="aw-nav"><div class="row" style="height:3rem"><span class="t-title grow" style="font-size:var(--fs-page)">Canopy</span>'+ic(SRCH)+ic(PLUS)+'</div><div class="lbl">Projects</div>'
    for p,on in [("canopy",1),("monocode-ref",0),("Home lab",0)]:
        s+=f'<div class="row{" on" if on else ""}">{FOLD}<span class="n">{p}</span></div>'
        if on and tree: s+='<div class="tree">'+''.join(f'<div class="row">{dot(x[1])}<span class="n">{x[0]}</span></div>' for x in CHATS)+'</div>'
    return s+'</nav>'
def head(t): return f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="study.css"><link rel="stylesheet" href="page.css"></head><body><div class="field"></div><div class="app">'
def sec(t,n,body,extra=''): return f'<section class="cg-glass sec"><div class="sec-h"><span class="t-title">{t}</span><span class="chip">{n}</span><span class="grow"></span>{extra}</div>{body}</section>'
# A: Canopy layout (bar, chat, details aside) with project sections in the aside
A=head("Variant A")+side(True)+f'''<div class="main"><div class="head"><span class="chip">{dot("busy")}Running now</span><div class="seg"><span class="on">Chat</span><span>Automations</span></div><span class="grow"></span>{ic(SRCH)}</div>
<div class="scroll"><div class="msgs"><div class="t-title" style="font-size:var(--fs-page)">canopy</div><div class="t-meta">~/Documents/Personal/canopy · 4 chats</div>
<div class="me">The fold jitter only happens when a project has more than 8 chats.</div><div class="say">Found it. The row height is measured before fonts load, so the fold animates from the wrong height. I am measuring after fonts.ready instead.</div></div></div>
<div class="cg-glass composer"><span>Message canopy</span>{ic(SEND)}</div></div>
<aside class="cg-glass aside"><div class="tabs"><span class="on">Overview</span><span>Board</span><span>Files</span></div>
<div class="lbl">Automations</div>{autos()}<div class="lbl">Board: In progress</div>{board()}<div class="lbl">Files</div>{files()}</aside></div></body></html>'''
# B: purpose-built page
B=head("Variant B")+side(False)+f'''<div class="main"><div class="head"><span class="t-title" style="font-size:var(--fs-page)">canopy</span><span class="t-meta">~/Documents/Personal/canopy · main · 4 chats, 3 automations</span><span class="grow"></span><button class="chip">New chat</button>{ic(PLUS)}</div>
<div class="grid">{sec("Chats",4,chats())}{sec("Automations",3,autos())}{sec("Board",3,board())}{sec("Files",6,files())}</div></div></div></body></html>'''
open('variant-a.html','w',encoding='utf-8').write(A); open('variant-b.html','w',encoding='utf-8').write(B)
