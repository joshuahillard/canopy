import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Eighth pass, 2026-12-20 21:30 ET: command center, from the three references Josh sent (MESH agent OS, AgentOS dark
# and light): KPI strip with sparklines, a crew graph (sources, crews, where the writes land), an approval queue
# and a fleet table. Variant B in variant-b.html is Codex's take on the same brief.
# Sixth pass, 2026-12-20 21:00 ET: one variant. Crews tell the story; each agent is a thread under its crew.
# Fifth pass kept the thread model: every cloud agent is a chat thread. Its run is a message in its own words,
# its finding is a question Josh answers in the thread. Message text is quoted from the agents' reports in
# 20 Outputs/Cloud/<task>/<date>.md, trimmed. States and times come from state.json and needs-josh.json.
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
def crew_state(ag):
    for s in ("wait","busy"):
        if any(a[1]==s for a in ag): return s
    return "ok" if any(a[1]=="ok" for a in ag) else "soon"
RUNS={"Morning agenda":6,"One-on-one owed":7,"Work memory sweep":7,"Board hygiene audit":7,"Board hygiene":7,"CED reconcile":7,"Inbound asks":48,"EOW release notes":1,"Product release digest":1,"Cloud health check":1,"Env check":1}
QUEUE=[("Solutions board",k,v) for k,v in AUDIT_ASK[1]]+[("Releases","Drive gap","Send the Dec 18 notes to the Doc as drafted, or rerun once Drive is connected"),("Releases","Voice gap","Accept the hand humanizer pass on the Dec 18 notes, or wait for the voice profile in the cloud"),("Harness","Connector","Drive is not connected in the cloud: the huddle notes doc and the Doc write were skipped")]
SOURCES=["Slack","Granola","Linear","ClickUp","GitHub"]; OUTS=["Work vault","Slack DM","Google Doc","ClickUp","Linear"]
FLOW={"Your day":(["Slack","Granola","Linear"],["Work vault","Google Doc"]),"Solutions board":(["ClickUp","Linear"],["Work vault","ClickUp","Linear"]),"Support and asks":(["Slack","Linear"],["Work vault","Slack DM"]),"Releases":(["GitHub","Linear"],["Work vault","Google Doc"]),"Harness":(["Slack","GitHub"],["Work vault","Slack DM"])}
def spark(vals,c):
    mx=max(vals); pts=" ".join(f"{i*64/(len(vals)-1):.0f},{20-v/mx*18:.1f}" for i,v in enumerate(vals))
    return f'<svg class="spark" viewBox="0 0 64 22" style="--c:{c}"><polyline points="{pts}"/><circle cx="64" cy="{20-vals[-1]/mx*18:.1f}" r="1.6"/></svg>'
def kpi(l,n,sub,vals,c): return f'<div class="cg-glass kpi"><div class="t-quiet kpi-l">{l}</div><div class="kpi-r"><span class="kpi-n">{n}</span>{spark(vals,c)}</div><div class="t-meta">{sub}</div></div>'
def yc(i): return 10+20*i
def gn(i,t,extra=""): return f'<div class="cg-glass gn{extra}" style="top:{yc(i)}%">{t}</div>'
def edges(side):
    p=""
    for ci,(cr,c,ag) in enumerate(CREWS):
        names=FLOW[cr][side]; pool=SOURCES if side==0 else OUTS
        for n in names:
            i=pool.index(n); y1,y2=(yc(i),yc(ci)) if side==0 else (yc(ci),yc(i))
            cls="e"+(" gap" if n=="Google Doc" else "")+(" busy" if cr=="Harness" and n=="Slack DM" else "")
            p+=f'<path class="{cls}" style="--c:{c}" d="M0,{y1} C50,{y1} 50,{y2} 100,{y2}"/>'
    return f'<svg class="edges" viewBox="0 0 100 100" preserveAspectRatio="none">{p}</svg>'
def crewnode(i,cr,c,ag):
    s=crew_state(ag); needs=sum(a[6] for a in ag)
    return gn(i,f'<div class="gn-h"><span class="t-title grow">{cr}</span><span class="pill {s}">{dot(s)}{HEALTH[s]}{f" {needs}" if s=="wait" else ""}</span></div><div class="marks">{"".join(cmark(c,a[1],"sm") for a in ag)}</div>'," crew")
def graph():
    src="".join(gn(i,n) for i,n in enumerate(SOURCES)); out="".join(gn(i,n+(' <span class="t-quiet">no Drive</span>' if n=="Google Doc" else "")," gap" if n=="Google Doc" else "") for i,n in enumerate(OUTS))
    crews="".join(crewnode(i,*cr) for i,cr in enumerate(CREWS))
    return f'<div class="cg-glass panel gpanel"><div class="p-h"><span class="t-title">Crew graph</span><span class="t-quiet grow">what each crew reads, and where its writes land · today</span><span class="chip">{dot("busy")} 1 running</span><span class="chip">{dot("wait")} Drive gap</span></div><div class="graph"><div class="col">{src}</div>{edges(0)}<div class="col">{crews}</div>{edges(1)}<div class="col">{out}</div></div></div>'
COLOR={cr:c for cr,c,_ in CREWS}
def queue():
    rows="".join(f'<div class="q-row"><span class="dot wait"></span><span class="grow"><span class="q-k">{k}</span>{v}</span><span class="chip" style="--crew:{COLOR[cr]}"><i class="sw"></i>{cr}</span><button class="chip go">Review</button></div>' for cr,k,v in QUEUE)
    return f'<div class="cg-glass panel"><div class="p-h"><span class="t-title grow">Needs you</span><span class="pill wait">{NEEDS} open</span></div>{rows}<div class="t-quiet p-f">Review opens the item in its crew\'s thread. Approve there runs the write through the connected write gate.</div></div>'
def frow(a,cr,c):
    n,s,_,last,nxt,_,_=a; r=RUNS.get(n,0)
    ok="100%" if r>1 else ("first run" if r==1 else "")
    return f'<div class="f-row{" soon" if s=="soon" else ""}">{cmark(c,s,"sm")}<span class="f-n">{n}</span><span class="f-c t-meta"><i class="sw" style="--crew:{c}"></i>{cr}</span><span class="f-s"><span class="pill {s}">{dot(s)}{HEALTH[s]}</span></span><span class="f-r"><span class="bar"><i style="width:{r/48*100:.0f}%"></i></span>{r or ""}</span><span class="f-ok t-meta">{ok}</span><span class="t-meta f-t">{last}</span><span class="t-meta f-t">{nxt}</span><span class="f-a">{"<button class=chip>Report</button>" if ":" in last else ""}</span></div>'
def fleet():
    head='<div class="f-row f-head t-quiet"><span></span><span class="f-n">Agent</span><span class="f-c">Crew</span><span class="f-s">Status</span><span class="f-r">Runs, 7 days</span><span class="f-ok">Success</span><span class="f-t">Last</span><span class="f-t">Next</span><span class="f-a"></span></div>'
    return f'<div class="cg-glass panel"><div class="p-h"><span class="t-title grow">Agent fleet</span><span class="t-quiet">16 agents · Inbound asks runs hourly, the rest daily or weekly</span></div>{head}'+"".join(frow(a,cr,c) for cr,c,ag in CREWS for a in ag)+'</div>'
BANNER="linear-gradient(90deg,"+",".join(f"color-mix(in srgb,{c} 55%,transparent)" for _,c,_ in CREWS)+")"
A=head("Variant A")+side()+f"""<div class="main"><div class="scroll pad"><header class="nk-page-header"><div class="nk-banner" style="background-image:{BANNER}"></div><div class="nk-page-header-row"><div><h1 class="nk-page-title">Cloud agents</h1><p class="nk-page-sub">Sun Dec 20 · fleet healthy · {NEEDS} things need you · read from the work vault 2 min ago</p></div><div class="nk-page-actions"><div class="seg"><span class="on">Today</span><span>This week</span></div>{ic(SRCH)}</div></div></header>
<div class="kpis">{kpi("Agents live",16,"11 ran today · 5 start Monday",[9,10,11,11,11,11,16],"var(--accent-text)")}{kpi("Runs today",14,"all 14 wrote a report",[9,11,12,11,13,6,14],"var(--done)")}{kpi("Needs you",NEEDS,"4 batches · 2 gaps · 1 connector",[2,3,5,4,6,7,7],"var(--waiting)")}{kpi("Harness lines",5,"one cause: Drive is not in the cloud",[0,1,1,2,3,5,5],"var(--idle)")}</div>
<div class="mainrow">{graph()}{queue()}</div>
{fleet()}</div></div></div></body></html>"""
open('variant-a.html','w',encoding='utf-8').write(A)
