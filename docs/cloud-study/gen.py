import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Ninth pass, 2026-12-20: the dense command center Josh picked (B), with the Canopy header, queue air and the
# crew-colored graph. Earlier passes are described in README.md. Data is real as of Sun 2026-12-20 from the work vault.
# Agent fields: name, state, cadence, last, next, preview, needs
CREWS = [
 ("Your day", "var(--accent-text)", [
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
 ("Support and asks", "var(--model-codex)", [
  ("Inbound asks","ok","hourly, work hours","1:41 pm","Mon 8:00 am","No new asks since 1:40 pm.",0),
  ("FDE assignment digest","soon","weekdays 8:30 am","","Mon 8:30 am","Starts Monday.",0),
  ("Linear watch","soon","every 2 h, weekdays","","Mon 8:00 am","Starts Monday.",0),
 ]),
 ("Releases", "var(--cc-7)", [
  ("EOW release notes","wait","Fri 1:30 pm","1:49 pm","Fri 1:30 pm","Draft for your review. Not sent, not in the Google Doc.",2),
  ("Product release digest","ok","Fri 1:30 pm","1:36 pm","Fri 1:30 pm","Draft ready with its source links. Staging items kept out.",0),
 ]),
 ("Harness", "var(--idle)", [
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
CM='<svg class="cm" viewBox="0 0 24 24" style="--c:{c}"><path class="leaf" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z"/><path class="leaf" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z"/><path class="bud" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"/><rect class="stem" x="10.4" y="14.5" width="3.2" height="8" rx="1.2"/></svg>'
def cmark(c,s,size=""): return CM.format(c=c).replace('class="cm"',f'class="cm {size} {s}"'.replace("  "," "))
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
HEALTH={"wait":"Needs you","busy":"Running","ok":"Fine","soon":"Starts Mon"}
STATUS={"wait":"Needs you","busy":"Running","ok":"Reported","soon":"Scheduled"}
def crew_state(ag):
    for s in ("wait","busy"):
        if any(a[1]==s for a in ag): return s
    return "ok" if any(a[1]=="ok" for a in ag) else "soon"
RUNS={"Morning agenda":7,"One-on-one owed":7,"Work memory sweep":7,"Board hygiene audit":7,"Board hygiene":7,"CED reconcile":7,"Inbound asks":50,"EOW release notes":1,"Product release digest":1,"Cloud health check":1,"Env check":1}
COLOR={cr:c for cr,c,_ in CREWS}
QUEUE=[("Solutions board",k,v) for k,v in AUDIT_ASK[1]]+[("Releases","Drive","Send the Dec 18 notes to the Doc as drafted, or rerun once Drive is connected"),("Releases","Voice","Accept the hand humanizer pass on the Dec 18 notes, or wait for the voice profile in the cloud"),("Your day","Connector","Drive is not connected in the cloud, so the huddle notes doc was skipped")]
DEST={"Your day":[("Work vault",""),("Google Doc","gap")],"Solutions board":[("Work vault",""),("ClickUp and Linear","")],"Support and asks":[("Slack DM","")],"Releases":[("Google Doc","gap")],"Harness":[("Work vault",""),("Slack DM","busy")]}
def spark(vals,c):
    mx=max(vals); pts=" ".join(f"{i*64/(len(vals)-1):.0f},{20-v/mx*18:.1f}" for i,v in enumerate(vals))
    return f'<svg class="spark" viewBox="0 0 64 22" style="--c:{c}"><polyline points="{pts}"/><circle cx="64" cy="{20-vals[-1]/mx*18:.1f}" r="1.6"/></svg>'
def kpi(l,n,sub,vals,c): return f'<div class="cg-glass kpi"><div class="t-quiet kpi-l">{l}</div><div class="kpi-r"><span class="kpi-n">{n}</span>{spark(vals,c)}</div><div class="t-meta">{sub}</div></div>'
# graph geometry, in percent of the graph box: hubs 0-23, agent columns at 27 and 51 (21 wide), destinations at 84
def yc(i): return (i+.5)*20
def pos(i,k,n):
    row=0 if n<=2 else k//2; rows=1 if n<=2 else 2
    return yc(i)+(row-(rows-1)/2)*18, (k if n<=2 else k%2)
def edge(x1,y1,x2,y2,c,cls=""):
    mx=(x1+x2)/2
    return f'<path class="e {cls}" style="--c:{c}" d="M{x1},{y1} C{mx},{y1} {mx},{y2} {x2},{y2}"/>'
def graph():
    nodes=paths=""
    for i,(cr,c,ag) in enumerate(CREWS):
        s=crew_state(ag); needs=sum(a[6] for a in ag)
        nodes+=f'<div class="cg-glass hub" style="top:{yc(i)}%;--c:{c}"><span class="t-title">{cr}</span><div class="gn-h"><span class="marks grow">{"".join(cmark(c,a[1],"sm") for a in ag)}</span><span class="pill {s}">{dot(s)}{HEALTH[s]}{f" {needs}" if s=="wait" else ""}</span></div></div>'
        for k,a in enumerate(ag):
            y,col=pos(i,k,len(ag)); x=26+23*col
            nodes+=f'<div class="cg-glass node{" soon" if a[1]=="soon" else ""}" style="top:{y}%;left:{x}%;--c:{c}">{cmark(c,a[1],"sm")}<span class="grow">{a[0]}</span>{dot(a[1])}</div>'
            paths+=edge(23,yc(i),x,y,c)
        ds=DEST[cr]
        for j,(d,kind) in enumerate(ds):
            y=yc(i)+(j-(len(ds)-1)/2)*18
            nodes+=f'<div class="cg-glass dest {kind}" style="top:{y}%">{d}{" <span class=t-quiet>no Drive</span>" if kind=="gap" else ""}</div>'
            paths+=edge(71,yc(i),84,y,c,kind)
    return f'<div class="cg-glass panel"><div class="p-h"><span class="t-title">Crew activity</span><span class="t-quiet grow">crews, their agents, and where the writes land · today</span><span class="chip">{dot("busy")} 1 running</span><span class="chip">{dot("wait")} Drive gap</span></div><div class="graph"><svg class="edges" viewBox="0 0 100 100" preserveAspectRatio="none">{paths}</svg>{nodes}</div><div class="t-quiet p-f">Cloud health check running · FDE Assignment missed Dec 11, 14 and 15 in the digest channel</div></div>'
def queue():
    rows="".join(f'<div class="q-row"><span class="dot wait"></span><span class="grow"><span class="q-k"><i class="sw" style="--crew:{COLOR[cr]}"></i>{cr} · {k}</span>{v}</span><button class="chip go">Review</button></div>' for cr,k,v in QUEUE)
    return f'<div class="cg-glass panel"><div class="p-h"><span class="t-title grow">Needs you</span><span class="pill wait">{NEEDS} pending</span></div>{rows}</div>'
def frow(a,cr,c):
    n,s,_,last,nxt,_,_=a; r=RUNS.get(n,0)
    ok="100%" if r>1 else ("First run" if r==1 else "Pending")
    return f'<tr class="{s}"><td>{cmark(c,s,"sm")}{n}</td><td><i class="sw" style="--crew:{c}"></i>{cr}</td><td><span class="pill {s}">{dot(s)}{STATUS[s]}</span></td><td>{r}</td><td>{ok}</td><td>{last or "Not run"}</td><td>{nxt or "Complete"}</td><td><button class="chip">{"Report" if last else "Preview"}</button></td></tr>'
def fleet():
    return f'<div class="cg-glass panel fleet"><div class="p-h"><span class="t-title grow">Agent fleet</span><span class="t-quiet">runs in 7 days are illustrative · success means the run wrote its report</span></div><table><thead><tr><th>Agent</th><th>Crew</th><th>Status</th><th>Runs 7d</th><th>Success</th><th>Last</th><th>Next</th><th></th></tr></thead><tbody>'+"".join(frow(a,cr,c) for cr,c,ag in CREWS for a in ag)+'</tbody></table></div>'
BANNER="linear-gradient(90deg,"+",".join(f"color-mix(in srgb,{c} 55%,transparent)" for _,c,_ in CREWS)+")"
B=head("Variant B")+side()+f"""<div class="main"><div class="scroll pad"><header class="nk-page-header"><div class="nk-banner" style="background-image:{BANNER}"></div><div class="nk-page-header-row"><div><h1 class="nk-page-title">Cloud agents</h1><p class="nk-page-sub">Sun Dec 20 · fleet healthy · {NEEDS} things need you · read from the work vault 2 min ago</p></div><div class="nk-page-actions"><div class="seg"><span class="on">Today</span><span>This week</span></div>{ic(SRCH)}</div></div></header>
<div class="kpis">{kpi("Agents live",16,"11 ran today · 5 start Monday",[9,10,11,11,11,11,16],"var(--accent-text)")}{kpi("Runs today",14,"all 14 wrote a report",[9,11,12,11,13,6,14],"var(--done)")}{kpi("Needs you",NEEDS,"4 batches · 2 release gaps · 1 connector",[2,3,5,4,6,7,7],"var(--waiting)")}{kpi("Harness lines",5,"one cause: Drive is not in the cloud",[0,1,1,2,3,5,5],"var(--idle)")}</div>
<div class="mainrow">{graph()}{queue()}</div>
{fleet()}</div></div></div></body></html>"""
open('variant-b.html','w',encoding='utf-8').write(B)
