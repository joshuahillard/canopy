import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Twelfth pass, 2026-12-20 22:30 ET: a chart row (runs by crew, needs-you trend, outcomes, activity heatmap) on the validated cc palette; the run log goes. Eleventh pass, 2026-12-20 22:05 ET: the tenth pass with a grouped queue, glass-lite cards and crew color on every panel. Tenth pass, 2026-12-20 21:20 ET: the MESH shape with Codex's critique as the spec: flat near-black panels, one
# hairline, a strict type scale, a live run canvas, a crew strip, five fleet rows. Earlier passes are in README.md.
# Agent fields: name, state, cadence, last, next, preview, needs
CREWS = [
 ("Your day", "var(--cc-3)", [
  ("Morning agenda","ok","weekdays 7:30 am","12:45 pm","Mon 7:30 am","Agenda written. 25 Outstanding rows: 15 carried, 10 new.",1),
  ("One-on-one owed","ok","daily 1:35 pm","1:35 pm","Mon 1:35 pm","Nothing owed this week.",0),
  ("Work memory sweep","ok","daily 1:40 pm","1:40 pm","Mon 1:40 pm","Receipts and Recent Work agree. Nothing to repair.",0),
  ("FORGE Pod agenda","soon","Tue and Thu 8:00 am","","Tue 8:00 am","Starts Tuesday.",0),
 ]),
 ("Solutions board", "var(--cc-1)", [
  ("Board hygiene audit","wait","daily 1:30 pm","1:57 pm","Mon 1:30 pm","Board accuracy 62 percent. Four approval batches wait on you.",4),
  ("Board hygiene","ok","daily 1:30 pm","1:55 pm","Mon 1:30 pm","17 departed-owner cards, 2 staffing gaps, 23 past due.",0),
  ("CED reconcile","ok","daily 1:30 pm","1:37 pm","Mon 1:30 pm","455 ClickUp cards against 375 CED issues. 151 updates written.",0),
  ("Dell alignment","soon","weekdays 8:00 am","","Mon 8:00 am","Starts Monday.",0),
 ]),
 ("Support and asks", "var(--cc-4)", [
  ("Inbound asks","ok","hourly, work hours","1:41 pm","Mon 8:00 am","No new asks since 1:40 pm.",0),
  ("FDE assignment digest","soon","weekdays 8:30 am","","Mon 8:30 am","Starts Monday.",0),
  ("Linear watch","soon","every 2 h, weekdays","","Mon 8:00 am","Starts Monday.",0),
 ]),
 ("Releases", "var(--cc-7)", [
  ("EOW release notes","wait","Fri 1:30 pm","1:49 pm","Fri 1:30 pm","Draft for your review. Not sent, not in the Google Doc.",2),
  ("Product release digest","ok","Fri 1:30 pm","1:36 pm","Fri 1:30 pm","Draft ready with its source links. Staging items kept out.",0),
 ]),
 ("Harness", "var(--cc-5)", [
  ("Cloud health check","busy","hourly","7:20 pm","8:14 pm","Reading #fde-asks-digest-test for today's post",0),
  ("Env check","ok","once","Dec 19","","Cloud environment verified: push, skills folder and connectors.",0),
  ("Vault tests","soon","daily 6:00 am","","Mon 6:00 am","Starts Monday.",0),
 ]),
]
AGENTS=[a for _,_,ag in CREWS for a in ag]
NEEDS=sum(a[6] for a in AGENTS)
AUDIT_ASK=("4 approval batches wait on you.",[
 ("Batch 1","Move 5 complete-status cards out of Active to Done"),
 ("Batch 2","Name new owners for 10 Active cards held only by departed people, and unassigned Bamboo Health"),
 ("Batch 3","Move rows B1 to B15 to Backlog: Active with no 7-day evidence"),
 ("Batch 4","Promote B16 to B18 and create Triage card B19 for SPS Commerce")])
def ic(p): return f'<button class="ib"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS='<path d="M8 3v10M3 8h10"/>'; SRCH='<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'
NAV=[("Home","M3 8l5-5 5 5v5H3z"),("Inbox","M3 9h3l1 2h2l1-2h3M3 9V4h10v5M3 9v3h10V9"),("Cloud agents","M5 12a3 3 0 0 1 0-6 4 4 0 0 1 7.5 1A2.5 2.5 0 0 1 12 12z"),("Seasons","M8 3v10M3 8h10M4.5 4.5l7 7M11.5 4.5l-7 7"),("Systems","M3 4h10v3H3zM3 9h10v3H3z"),("Forest","M8 2l3 5H5zM8 6l3 5H5zM8 11v3")]
def dot(s): return f'<span class="dot {s}"></span>'
def side():
    s='<nav class="aw-nav"><div class="row" style="height:3rem"><span class="t-title grow" style="font-size:var(--fs-page)">Canopy</span>'+ic(SRCH)+ic(PLUS)+'</div>'
    for n,p in NAV:
        s+=f'<div class="row{" on" if n=="Cloud agents" else ""}"><svg class="fi" viewBox="0 0 16 16"><path d="{p}"/></svg><span class="n">{n}</span>{"<span class=badge>"+str(NEEDS)+"</span>" if n=="Cloud agents" else ""}</div>'
    s+='<div class="lbl">Projects</div>'+''.join(f'<div class="row"><svg class="fi" viewBox="0 0 16 16"><path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/></svg><span class="n">{p}</span></div>' for p in ("canopy","work-vault","agent-rules"))
    return s+'</nav>'
def head(t): return f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title><link rel="stylesheet" href="../../web/node_modules/@fontsource-variable/ibm-plex-sans/index.css"><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="../../web/src/ui/shimmer.css"><link rel="stylesheet" href="../../web/src/ui/panel.css"><link rel="stylesheet" href="study.css"><link rel="stylesheet" href="page.css"></head><body><div class="field"></div><div class="app">'
HEALTH={"wait":"Needs you","busy":"Running","ok":"Healthy","soon":"Starts Mon"}
def crew_state(ag):
    for s in ("wait","busy"):
        if any(a[1]==s for a in ag): return s
    return "ok" if any(a[1]=="ok" for a in ag) else "soon"
RUNS={"Morning agenda":7,"One-on-one owed":7,"Work memory sweep":7,"Board hygiene audit":7,"Board hygiene":7,"CED reconcile":7,"Inbound asks":50,"EOW release notes":1,"Product release digest":1,"Cloud health check":1,"Env check":1}
QUEUE=[("Solutions board","4 batches",[v for k,v in AUDIT_ASK[1]],"High"),("Releases","2 decisions",["Send the Dec 18 notes to the Doc as drafted, or rerun once Drive is connected","Accept the hand humanizer pass on the Dec 18 notes, or wait for the voice profile in the cloud"],"High"),("Your day","1 connector",["Drive is not connected in the cloud, so the huddle notes doc was skipped"],"Low")]
COLOR={cr:c for cr,c,_ in CREWS}
CREWLINE={"Your day":"Agenda built, 25 open rows","Solutions board":"62% evidenced, 4 batches wait","Support and asks":"Quiet since 1:40 pm","Releases":"Dec 18 draft, 2 gaps","Harness":"Health check running"}
STEPS=[("Read reports","done","0.8s"),("Check channel","busy","3 min"),("Compare plan","next",""),("Write report","next",""),("Push branch","next","")]
EXPECT={"hourly, work hours":50,"once":1}
def pct(t):
    h,m=t.split(":"); m,ap=m.split(" "); h=int(h)%12+(12 if ap=="pm" else 0)
    return (h+int(m)/60-6)/15*100
DAYS=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"]
RUNDAY={"Your day":[3,3,3,3,3,3,3],"Solutions board":[3,3,3,3,3,3,3],"Support and asks":[8,8,8,8,8,1,5],"Releases":[0,0,0,0,0,0,2],"Harness":[0,0,0,0,0,1,1]}
NEEDDAY=[2,3,1,4,5,6,7]
OUTCOME={"Your day":(20,0,1),"Solutions board":(19,2,0),"Support and asks":(46,0,0),"Releases":(0,2,0),"Harness":(1,0,1)}
HOURS=list(range(6,21))
def heatval(d,h):
    v=0
    if h==7: v+=1
    if h==13: v+=3
    if h==8 and d<5: v+=2
    if 9<=h<=17 and d<5: v+=1
    if d==6 and h==19: v+=1
    if d==6 and h==13: v+=2
    return v
def legend(items): return '<div class="lgd">'+"".join(f'<span><i style="background:{c}"></i>{n}</span>' for n,c in items)+'</div>'
def chart(t,s,body,lg=""): return f'<div class="card ch"><div class="c-t">{t}</div><div class="c-s">{s}</div>{lg}{body}</div>'
def runsbars():
    mx=max(sum(RUNDAY[cr][i] for cr in RUNDAY) for i in range(7)); cols=""
    for i,d in enumerate(DAYS):
        segs="".join(f'<i style="height:{RUNDAY[cr][i]/mx*100:.0f}%;background:{COLOR[cr]}"></i>' for cr,_,_ in reversed(CREWS) if RUNDAY[cr][i])
        tot=sum(RUNDAY[cr][i] for cr in RUNDAY)
        cols+=f'<div class="bc"><div class="bv">{tot}</div><div class="bs">{segs}</div><div class="bl">{d}</div></div>'
    return chart("Runs per day","Last 7 days, stacked by crew",f'<div class="bars">{cols}</div>',legend([(cr,c) for cr,c,_ in CREWS]))
def needline():
    mx=max(NEEDDAY); pts=" ".join(f"{i*300/6:.0f},{92-v/mx*80:.1f}" for i,v in enumerate(NEEDDAY))
    grid="".join(f'<line x1="0" x2="300" y1="{92-k/mx*80:.1f}" y2="{92-k/mx*80:.1f}"/>' for k in (0,mx//2,mx))
    svg=f'<svg class="ln" viewBox="0 0 300 100" preserveAspectRatio="none"><g class="grid">{grid}</g><polyline points="{pts}"/><circle cx="300" cy="{92-NEEDDAY[-1]/mx*80:.1f}" r="4"/></svg>'
    lbl='<div class="axis">'+"".join(f"<span>{d}</span>" for d in DAYS)+'</div>'
    return chart("Needs you at end of day",f"{NEEDDAY[-1]} today · up from {NEEDDAY[0]} on Monday",svg+lbl)
def outcomes():
    mx=max(sum(v) for v in OUTCOME.values()); rows=""
    for cr,c,_ in CREWS:
        ok,wait,skip=OUTCOME[cr]; segs="".join(f'<i style="width:{n/mx*100:.1f}%;background:{col}"></i>' for n,col in ((ok,"var(--done)"),(wait,"var(--waiting)"),(skip,"var(--idle)")) if n)
        rows+=f'<div class="ob"><span class="ob-l">{cr}</span><span class="ob-b">{segs}</span><span class="ob-n">{ok+wait+skip}</span></div>'
    return chart("Outcomes by crew","Runs in 7 days: reported, needs you, skipped",rows,legend([("Reported","var(--done)"),("Needs you","var(--waiting)"),("Skipped","var(--idle)")]))
def heatmap():
    mx=max(heatval(d,h) for d in range(7) for h in HOURS)
    cells="".join(f'<i style="opacity:{.12+heatval(d,h)/mx*.88:.2f}"></i>' if heatval(d,h) else '<i class="z"></i>' for d in range(7) for h in HOURS)
    days="".join(f"<span>{d}</span>" for d in DAYS); hours="".join(f"<span>{h}</span>" for h in ("6 am","9 am","noon","3 pm","6 pm","9 pm"))
    return chart("When agents run","Runs by hour and weekday, 6 am to 9 pm",f'<div class="hm"><div class="hm-d">{days}</div><div class="hm-g">{cells}</div><div class="hm-h">{hours}</div></div>')
def spark(vals,c):
    mx=max(vals); pts=" ".join(f"{i*96/(len(vals)-1):.0f},{30-v/mx*26:.1f}" for i,v in enumerate(vals))
    return f'<svg class="spark" viewBox="0 0 96 32" style="--c:{c}"><polyline points="{pts}"/><circle cx="96" cy="{30-vals[-1]/mx*26:.1f}" r="2"/></svg>'
def kpi(l,n,sub,vals,c): return f'<div class="card kpi"><div class="k-l">{l}</div><div class="k-r"><span class="k-n" style="--c:{c}">{n}</span>{spark(vals,c)}</div><div class="k-s">{sub}</div></div>'
def liverun():
    nodes="".join(f'<div class="step {s}"><div class="s-h"><span class="s-n">{i+1}</span><span class="s-t">{t}</span></div><div class="s-m">{"done · "+d if s=="done" else ("running · "+d if s=="busy" else "next")}</div></div>' for i,(t,s,d) in enumerate(STEPS))
    ticks="".join(f'<i class="tk{" busy" if a[1]=="busy" else ""}" style="left:{pct(a[3]):.1f}%;--crew:{c}"></i>' for cr,c,ag in CREWS for a in ag if ":" in a[3])
    return f'<div class="card run"><div class="c-h"><div><div class="c-t">Live run</div><div class="c-s">Cloud health check · Harness · started 7:20 pm · step 2 of 5 · done by 8:14 pm</div></div><span class="pill busy">{dot("busy")}Live</span></div><div class="canvas">{nodes}</div><div class="c-h tl-h"><div><div class="c-t">Runs today</div><div class="c-s">11 agents ran · one mark per last run · colored by crew</div></div></div><div class="tl">{ticks}</div><div class="tl-l"><span>6 am</span><span>9 am</span><span>noon</span><span>3 pm</span><span>6 pm</span><span>9 pm</span></div></div>'
def queue():
    rows="".join(f'<div class="q" style="--crew:{COLOR[cr]}"><div class="q-b"><div class="q-h"><span class="q-t">{cr}</span><span class="q-c">{n}</span><span class="sev {p.lower()}">{p}</span><button class="btn">Review</button></div>{"".join(f"<div class=q-i>{v}</div>" for v in items)}</div></div>' for cr,n,items,p in QUEUE)
    return f'<div class="card"><div class="c-h"><div><div class="c-t">Approval queue</div><div class="c-s">Writes paused for your call · {NEEDS} items in 3 crews</div></div><span class="pill wait">{dot("wait")}{NEEDS} pending</span></div>{rows}</div>'
def crews():
    cards=""
    for cr,c,ag in CREWS:
        s=crew_state(ag); ran=[a for a in ag if ":" in a[3]]; nxt=min((a[4] for a in ag if a[4]),key=len)
        cards+=f'<div class="card crew" style="--crew:{c}"><div class="cw-h"><span class="cw-n">{cr}</span><span class="pill {s}">{dot(s)}{HEALTH[s]}</span></div><div class="cw-l">{CREWLINE[cr]}</div><div class="cw-m">{len(ag)} agents · {len(ran)} ran today</div><div class="cw-m">next {nxt}</div></div>'
    return f'<div class="crews">{cards}</div>'
def frow(a,cr,c):
    n,s,cad,last,nxt,_,_=a; r=RUNS.get(n,0); ex=EXPECT.get(cad,1 if cad.startswith(("Fri","Tue")) else 7)
    return f'<tr class="{s}"><td><i class="sw" style="--crew:{c}"></i>{n}</td><td style="--crew:{c}"><span class="cw">{cr}</span></td><td><span class="pill {s}">{dot(s)}{HEALTH[s] if s!="ok" else "Reported"}</span></td><td class="num">{r}</td><td><span class="bar"><i style="width:{min(100,r/ex*100):.0f}%"></i></span></td><td class="num">{"100%" if r>1 else ("first run" if r else "")}</td><td>{last or "not run"}</td><td>{nxt or "complete"}</td><td class="act">{"<button class=btn>Report</button>" if last else ""}</td></tr>'
def fleet():
    rows=[(a,cr,c) for cr,c,ag in CREWS for a in ag]
    rows.sort(key=lambda t:{"wait":0,"busy":1,"ok":2,"soon":3}[t[0][1]])
    return f'<div class="card"><div class="c-h"><div><div class="c-t">Agent fleet</div><div class="c-s">16 agents · needs you and running first</div></div><button class="btn">Show all 16</button></div><table><thead><tr><th>Agent</th><th>Crew</th><th>Status</th><th class="num">Runs 7d</th><th>Of expected</th><th class="num">Success</th><th>Last</th><th>Next</th><th></th></tr></thead><tbody>'+"".join(frow(*t) for t in rows[:5])+'</tbody></table></div>'
B=head("Variant B")+side()+f"""<div class="main"><div class="scroll pad"><div class="top"><div><h1 class="h1">Cloud agents</h1><p class="sub">Sun Dec 20 · fleet healthy · {NEEDS} actions need you · work vault read 2 min ago</p></div><div class="actions"><div class="seg"><span class="on">Today</span><span>This week</span></div>{ic(SRCH)}</div></div>
<div class="kpis">{kpi("Active agents",16,"11 ran today · 5 start Monday",[9,10,11,11,11,11,16],"var(--accent-text)")}{kpi("Runs today",14,"14 of 14 wrote a report",[9,11,12,11,13,6,14],"var(--done)")}{kpi("Needs you",NEEDS,"4 batches · 2 gaps · 1 connector",[2,3,5,4,6,7,7],"var(--waiting)")}{kpi("Harness lines",5,"one cause · Drive is not in the cloud",[0,1,1,2,3,5,5],"var(--text-3)")}</div>
<div class="charts">{runsbars()}{needline()}{outcomes()}{heatmap()}</div>
<div class="mid">{liverun()}{queue()}</div>
{crews()}
{fleet()}</div></div></div></body></html>"""
open('variant-b.html','w',encoding='utf-8').write(B)
