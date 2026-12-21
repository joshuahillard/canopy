import os, re
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Agents as they stand on Sun 2026-12-20 19:53 ET. Names, states, last runs and needs-you counts come from
# 20 Outputs/Cloud/<task>/state.json and needs-josh.json; the one-line summaries paraphrase each report.
# Agents marked soon are the five cloud tasks whose Live from date is Mon 2026-12-21 (cloud health check report).
# Fields: name, state, cadence, last, next, line, needs, runs today [(start h, end h, state)], outputs [(mark, text)], for-you titles
CREWS = [
 ("Your day", "var(--accent-text)", "Builds your agenda and keeps your memory straight before you sit down.", [
  ("Morning agenda","ok","weekdays 7:30 am","12:45 pm","Mon 7:30 am","Built the Dec 20 agenda. One gap: the Drive connector was not in the run, so the huddle notes doc was skipped.",1,[(12.3,12.75,"ok")],[("github","Daily-Agenda-2026-12-20.md"),("inbox","1 finding")],["Drive connector missing: huddle notes doc skipped"]),
  ("One-on-one owed","ok","daily 1:35 pm","1:35 pm","Mon 1:35 pm","Nothing owed this week.",0,[(13.58,13.6,"ok")],[("github","report")],[]),
  ("Work memory sweep","ok","daily 1:40 pm","1:40 pm","Mon 1:40 pm","Receipts and Recent Work agree. Nothing to repair.",0,[(13.66,13.68,"ok")],[("github","report")],[]),
  ("FORGE Pod agenda","soon","Tue and Thu 8:00 am","","Tue 8:00 am","Starts Tuesday. Adds the first-pass agenda to the running Pod doc.",0,[],[("google","FORGE Pod running doc")],[]),
 ]),
 ("Solutions board", "var(--cc-1)", "Keeps the Solutions board and Linear CED honest with each other.", [
  ("Board hygiene audit","wait","daily 1:30 pm","1:57 pm","Mon 1:30 pm","4 approval batches wait on you: 5 cards to Done, 10 departed-owner cards, 15 to Backlog, 3 to promote.",6,[(13.58,13.95,"wait")],[("clickup","56 cards read"),("linear","CED"),("github","report")],["Batch 1: move 5 complete-status cards out of Active to Done","Batch 2: name owners for 10 cards held by departed people","Batch 3: move B1 to B15 to Backlog, no 7-day evidence","Batch 4: promote B16 to B18"]),
  ("Board hygiene","ok","daily 1:30 pm","1:55 pm","Mon 1:30 pm","Flagged 17 departed-owner cards, 2 staffing gaps and 23 Active cards past due.",0,[(13.58,13.92,"ok")],[("clickup","17 cards flagged"),("linear","5 closed in Linear, open on board")],[]),
  ("CED reconcile","ok","daily 1:30 pm","1:37 pm","Mon 1:30 pm","ClickUp and Linear CED reconciled. Updates written with the ClickUp value winning.",0,[(13.58,13.62,"ok")],[("clickup","updates written"),("linear","CED")],[]),
  ("Dell alignment","soon","weekdays 8:00 am","","Mon 8:00 am","Starts Monday. Aligns Dell cards to the DELL Linear queue dates.",0,[],[("clickup","Dell cards"),("linear","DELL")],[]),
 ]),
 ("Support and asks", "var(--model-codex)", "Watches what comes in for you and who should pick it up.", [
  ("Inbound asks","ok","hourly, work hours","1:41 pm","Mon 8:00 am","No new asks since 1:40 pm.",0,[(13.66,13.69,"ok")],[("slack","2 threads watched"),("zendesk","0 new")],[]),
  ("FDE assignment digest","soon","weekdays 8:30 am","","Mon 8:30 am","Starts Monday. The health check found 3 missed posts: Dec 11, 14 and 15.",0,[],[("slack","#fde-asks-digest-test")],[]),
  ("Linear watch","soon","every 2 h, weekdays","","Mon 8:00 am","Starts Monday. DMs you the state of any ticket newly assigned to you.",0,[],[("linear","assigned to you"),("slack","DM")],[]),
 ]),
 ("Releases", "var(--cc-7)", "Turns the week's shipped work into notes Ben and Lauren read.", [
  ("EOW release notes","wait","Fri 1:30 pm","1:49 pm","Fri 1:30 pm","Dec 18 notes drafted for Ben and Lauren. 2 gaps: Drive and the Monday board snapshot were not readable.",2,[(13.58,13.82,"wait")],[("google","Dec 18 notes"),("github","report")],["Drive reads and the Monday board snapshot were not in the run","Data Lake and voice profile not readable from the cloud"]),
  ("Product release digest","ok","Fri 1:30 pm","1:36 pm","Fri 1:30 pm","Draft ready with its source links. Staging items kept out.",0,[(13.5,13.6,"ok")],[("google","draft"),("github","report")],[]),
 ]),
 ("Harness", "var(--idle)", "Checks that the other crews ran and that the cloud can reach what they need.", [
  ("Cloud health check","busy","hourly","7:20 pm","8:14 pm","Reading #fde-asks-digest-test for today's post",0,[(19.23,19.33,"ok sm"),(19.83,19.9,"busy")],[("github","claude/* branches"),("slack","#fde-asks-digest-test")],[]),
  ("Env check","ok","once","Dec 19","","Cloud environment verified: push, skills folder and connectors.",0,[],[("github","push ok")],[]),
  ("Vault tests","soon","daily 6:00 am","","Mon 6:00 am","Starts Monday. Runs the vault script tests in the cloud.",0,[],[("github","scripts tests")],[]),
 ]),
]
NOW=19.88
# Obsidian routes: the vault folder each agent's markdown is filed into. Unrouted agents stay in 20 Outputs/Cloud/<task>.
ROUTES={"Morning agenda":"20 Outputs/Daily Agenda","Board hygiene audit":"20 Outputs/Projects/Solutions Board/Reports","Board hygiene":"20 Outputs/Projects/Solutions Board/Reports","CED reconcile":"20 Outputs/Projects/Solutions Board/Reports","Dell alignment":"20 Outputs/Projects/Dell/Reports","EOW release notes":"20 Outputs/Projects/Releases/Drafts","Product release digest":"20 Outputs/Projects/Releases/Drafts","FORGE Pod agenda":"20 Outputs/Projects/FORGE Pod/Meetings","FDE assignment digest":"20 Outputs/Projects/Support/Reports","Inbound asks":"20 Outputs/Projects/Support/Reports"}
AGENTS=[a for _,_,_,ag in CREWS for a in ag]
COUNT={s:sum(1 for a in AGENTS if a[1]==s) for s in ("busy","wait","ok","soon")}
NEEDS=sum(a[6] for a in AGENTS)
LABEL={"busy":"Running now","wait":"Needs you","ok":"Ok","soon":"Starts this week"}
# Brand marks come from web/src/logos.tsx so the study never carries a second copy of the path data.
LOGOS={m.group(1):m.group(2) for m in re.finditer(r"^\s*(\w+): '(<path.*?)',\s*$", open('../../web/src/logos.tsx',encoding='utf-8').read(), re.M)}
def mark(k):
    if k in LOGOS: return f'<svg class="mark" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd">{LOGOS[k]}</svg>'
    return f'<span class="mark-t">{ {"clickup":"ClickUp","slack":"Slack","inbox":"Inbox","obsidian":"Obsidian"}[k] }</span>'
CM='<svg class="cm" viewBox="0 0 24 24" style="--c:{c}"><path class="leaf" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z"/><path class="leaf" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z"/><path class="bud" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"/><rect class="stem" x="10.4" y="14.5" width="3.2" height="8" rx="1.2"/></svg>'
def cmark(c,s,size=""): return CM.format(c=c).replace('class="cm"',f'class="cm {size} {s}"'.replace("  "," "))
def ic(p): return f'<button class="ib"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS='<path d="M8 3v10M3 8h10"/>'; SRCH='<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'; REFRESH='<path d="M13 8a5 5 0 1 1-1.5-3.5M13 3v2.5h-2.5"/>'; OPEN='<path d="M6 3H3v10h10v-3M9 3h4v4M13 3L7 9"/>'
NAV=[("Home","M3 8l5-5 5 5v5H3z"),("Inbox","M3 9h3l1 2h2l1-2h3M3 9V4h10v5M3 9v3h10V9"),("Cloud agents","M5 12a3 3 0 0 1 0-6 4 4 0 0 1 7.5 1A2.5 2.5 0 0 1 12 12z"),("Seasons","M8 3v10M3 8h10M4.5 4.5l7 7M11.5 4.5l-7 7"),("Systems","M3 4h10v3H3zM3 9h10v3H3z"),("Forest","M8 2l3 5H5zM8 6l3 5H5zM8 11v3")]
def dot(s): return f'<span class="dot {s}"></span>'
def side():
    s='<nav class="aw-nav"><div class="row" style="height:3rem"><span class="t-title grow" style="font-size:var(--fs-page)">Canopy</span>'+ic(SRCH)+ic(PLUS)+'</div>'
    for n,p in NAV: s+=f'<div class="row{" on" if n=="Cloud agents" else ""}"><svg class="fi" viewBox="0 0 16 16"><path d="{p}"/></svg><span class="n">{n}</span>{"<span class=badge>"+str(NEEDS)+"</span>" if n=="Cloud agents" else ""}</div>'
    s+='<div class="lbl">Projects</div>'+''.join(f'<div class="row"><svg class="fi" viewBox="0 0 16 16"><path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/></svg><span class="n">{p}</span></div>' for p in ("canopy","work-vault","agent-rules"))
    return s+'</nav>'
def head(t): return f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title><link rel="stylesheet" href="../../web/node_modules/@fontsource-variable/ibm-plex-sans/index.css"><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="../../web/src/ui/shimmer.css"><link rel="stylesheet" href="study.css"><link rel="stylesheet" href="page.css"></head><body><div class="field"></div><div class="app">'
def summary(): return f'<div class="sum"><span class="chip">{dot("busy")}Running now <b>{COUNT["busy"]}</b></span><span class="chip">{dot("wait")}Needs you <b>{COUNT["wait"]}</b><span class="t-quiet">{NEEDS} items</span></span><span class="chip">{dot("ok")}Ok <b>{COUNT["ok"]}</b></span><span class="chip">{dot("soon")}Starts this week <b>{COUNT["soon"]}</b></span><span class="chip">{mark("obsidian")}Work vault <b>{len(ROUTES)}</b><span class="t-quiet">routed · {len(AGENTS)-len(ROUTES)} in Cloud folder</span></span></div>'
def strip(a):
    n,s=a[0],a[1]
    if s=="wait": hist="ok ok ok wait ok ok ok ok wait ok ok ok ok wait".split()
    elif s=="soon": hist=['e']*14
    elif n=="Env check": hist=['e']*13+['ok']
    elif n=="Cloud health check": hist=['e']*12+['ok','busy']
    else: hist=['e']*11+['ok']*3
    return '<span class="strip">'+''.join(f'<i class="{c}"></i>' for c in hist)+'</span>'
def when(a): return (f'Last {a[3]}' if a[3] else 'Not yet run')+(f' · Next {a[4]}' if a[4] else '')
H0,H1=6,22
def pct(h): return f'{(h-H0)/(H1-H0)*100:.2f}%'
# A, fourth pass: attention first. Issues with their action on top, the running agent next, crews as quiet lists.
FIX=("Drive is not connected in the cloud environment","Morning agenda skipped the huddle notes doc and EOW release notes lost its Drive reads. One fix clears both.","Open cloud connectors")
ACTS={"Board hygiene audit":("Approve","Open report"),"EOW release notes":("Send to agent","Open draft")}
def byname(n): return next(a for a in AGENTS if a[0]==n)
def crewof(n): return next(cr[0] for cr in CREWS if any(a[0]==n for a in cr[3]))
def colorof(n): return next(cr[1] for cr in CREWS if any(a[0]==n for a in cr[3]))
def attn(n):
    a=byname(n); act,alt=ACTS[n]
    rows=''.join(f'<div class="act"><span class="grow n">{t}</span><button class="chip go">{act}</button></div>' for t in a[9])
    return f'<article class="cg-glass attn">{cmark(colorof(n),a[1])}<div class="card-b"><div class="card-h"><span class="t-title grow n">{n}</span><span class="t-quiet">{crewof(n)} · ran {a[3]}</span><button class="chip">{alt}</button></div><p class="issue">{a[5].split(". ")[0].rstrip(".")}.</p>{rows}</div></article>'
def running():
    a=next(x for x in AGENTS if x[1]=="busy")
    return f'<article class="cg-glass run-row">{cmark(colorof(a[0]),"busy")}<span class="t-title n">{a[0]}</span><span class="t-meta grow n"><span class="shimmer-text">{a[5]}</span> · step 14 · 3 min in</span><span class="t-quiet">done by {a[4]}</span><button class="chip">Watch</button></article>'
def vchip(a):
    p=ROUTES.get(a[0])
    return f'<span class="out v" title="{p}">{mark("obsidian")}<span class="n">{p.split("/")[-2] if p.endswith("Reports") or p.endswith("Drafts") or p.endswith("Meetings") else p.split("/")[-1]}</span></span>' if p else f'<span class="out v off">{mark("obsidian")}<span class="n">Set route</span></span>'
def arow(a,c):
    n,s=a[0],a[1]
    if s=="soon": tail=f'<span class="t-quiet">starts {a[4]}</span>'
    elif s=="busy": tail=f'<span class="t-quiet">running</span>'
    else: tail=f'<span class="t-quiet">{a[3]}{" · next "+a[4] if a[4] else ""}</span>'
    line=a[5].split(". ")[0] if s!="wait" else f'{a[6]} for you, above'
    return f'<div class="arow {s}">{cmark(c,s,"sm")}<span class="n an">{n}</span><span class="t-meta grow n">{line}</span>{tail}{vchip(a)}</div>'
def crewp(name,c,purpose,ag):
    return f'<section class="cg-glass crewp" style="--crew:{c}"><div class="crew-h"><span class="t-title">{name}</span><span class="t-meta grow n">{purpose}</span><span class="t-quiet">{sum(1 for a in ag if a[1]=="ok")} ok</span></div>{"".join(arow(a,c) for a in ag)}</section>'
WAIT=[a[0] for a in AGENTS if a[1]=="wait"]
A=head("Variant A")+side()+f'''<div class="main"><div class="head"><span class="t-title" style="font-size:var(--fs-page)">Cloud agents</span><span class="t-meta">{len(AGENTS)} agents in {len(CREWS)} crews · read from the work vault 2 min ago · Obsidian connected</span><span class="grow"></span><div class="seg"><span class="on">Crews</span><span>Timeline</span></div>{ic(REFRESH)}</div>
<div class="scroll pad">{summary()}
<div class="sec-h"><span class="t-title">Needs you</span><span class="t-meta grow">{NEEDS} items from {len(WAIT)} agents, and one fix that clears two of them</span></div>
<article class="cg-glass fix"><span class="marks">{cmark(colorof("Morning agenda"),"ok","sm")}{cmark(colorof("EOW release notes"),"wait","sm")}</span><div class="card-b"><span class="t-title">{FIX[0]}</span><span class="t-meta">{FIX[1]}</span></div><button class="chip go">{FIX[2]}</button></article>
<div class="attns">{"".join(attn(n) for n in WAIT)}</div>
<div class="sec-h"><span class="t-title">Running now</span><span class="t-meta grow">next fire Mon 6:00 am, Vault tests</span></div>{running()}
<div class="sec-h"><span class="t-title">Crews</span><span class="t-meta grow">{COUNT["ok"]} ok · {COUNT["soon"]} start this week · Codex cloud tasks: none yet</span></div>
<div class="crews">{"".join(crewp(*cr) for cr in CREWS)}</div></div></div></div></body></html>'''
# B: timeline rows with a detail aside
def lane(c,ag):
    rows=''
    for a in ag:
        blocks=''.join(f'<span class="blk {st}" style="left:{pct(s)};width:max({(e-s)/(H1-H0)*100:.2f}%,var(--blk-min))" title="{a[0]}">{"" if "sm" in st else a[0]}</span>' for s,e,st in a[7])
        if a[1]=="soon": blocks=f'<span class="ghost">starts {a[4]}</span>'
        rows+=f'<div class="lane{" on" if a[0]=="Board hygiene audit" else ""}"><span class="lane-n">{dot(a[1])}<span class="n grow">{a[0]}</span>{f"<span class=need>{a[6]}</span>" if a[6] else ""}</span><div class="lane-t">{blocks}</div></div>'
    return f'<div class="grp lbl">{c}</div>'+rows
def axis(): return '<div class="lane axis"><span class="lane-n"></span><div class="lane-t">'+''.join(f'<span class="tick" style="left:{pct(h)}">{(h-12 if h>12 else h)} {"pm" if h>=12 else "am"}</span>' for h in range(H0,H1+1,3))+'</div></div>'
NEXT=[("Mon 6:00 am","Vault tests","first run"),("Mon 7:30 am","Morning agenda","weekdays"),("Mon 8:00 am","Inbound asks, Dell alignment, Linear watch","3 agents"),("Mon 8:30 am","FDE assignment digest","first run"),("Mon 1:30 pm","Board hygiene, Board hygiene audit, CED reconcile","3 agents")]
def nextup(): return '<section class="cg-glass nxt"><div class="sec-h"><span class="t-title">Next up</span><span class="t-meta grow">after tonight\'s 8:14 pm health check</span></div>'+''.join(f'<div class="row"><span class="t-meta nxt-t">{t}</span><span class="n grow">{n}</span><span class="t-quiet">{m}</span></div>' for t,n,m in NEXT)+'</section>'
sel=AGENTS[4]
APPROVALS=["Move 5 complete-status cards out of Active to Done","Name new owners for 10 Active cards held only by departed people","Move rows B1 to B15 to Backlog: Active with no 7-day evidence","Promote B16 to B18: Thumbtack Email, Omni Fiber MariaDB, Ouster Phase 1"]
HARN=["Slack search was public-only, so private customer channels were not read","GitHub MCP refused, Slack sweep partial"]
def aside():
    return f'''<aside class="cg-glass aside"><div class="as-h">{dot(sel[1])}<span class="t-title grow" style="font-size:var(--fs-title)">{sel[0]}</span><span class="chip">{LABEL[sel[1]]}</span></div>
<div class="t-meta">{sel[2]} · {when(sel)}</div>{strip(sel)}
<div class="lbl">What it did</div><p class="say">Ran 13:35 to 13:57 ET. Read 56 Active Projects cards, the Linear CED team and the Work Memory digest, then wrote the field gap backfill and four approval batches to today's report.</p>
<div class="lbl">Needs you · {len(APPROVALS)} approvals</div>'''+''.join(f'<div class="item"><span class="grow">{t}</span><button class="chip go">Send to agent</button></div>' for t in APPROVALS)+f'<div class="lbl">Harness notes · {len(HARN)}</div>'+''.join(f'<div class="item quiet"><span class="grow t-meta">{t}</span></div>' for t in HARN)+f'<div class="as-f"><button class="chip"><svg class="fi" viewBox="0 0 16 16">{OPEN}</svg>Open report</button><button class="chip">Run now</button><button class="chip">Pause</button></div></aside>'
B=head("Variant B")+side()+f'''<div class="main"><div class="head"><span class="t-title" style="font-size:var(--fs-page)">Cloud agents</span><span class="t-meta">Today, Sun Dec 20 · {len(AGENTS)} agents in {len(CREWS)} crews</span><span class="grow"></span><div class="seg"><span>Crews</span><span class="on">Timeline</span></div>{ic(REFRESH)}</div>
<div class="split"><div class="center">{summary()}<section class="cg-glass tl"><div class="lanes">{axis()}{"".join(lane(cr[0],cr[3]) for cr in CREWS)}<span class="now" style="left:calc(var(--lane-n) + (100% - var(--lane-n)) * {(NOW-H0)/(H1-H0):.4f})"><em>7:53 pm</em></span></div></section>{nextup()}</div>{aside()}</div></div></div></body></html>'''
open('variant-a.html','w',encoding='utf-8').write(A); open('variant-b.html','w',encoding='utf-8').write(B)
