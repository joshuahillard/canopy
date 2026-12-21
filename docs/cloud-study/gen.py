import os
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Seventh pass, 2026-12-20 21:40 ET: tiles carry the day (a run strip, health word, next fire), stories are two
# sentences, agent lines fold under a summary row and open on a click (Solutions board is shown open).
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
# Each crew's story in two lines, its one ask card (or action), and what each agent said in at most two lines.
HEALTH={"wait":"Needs you","busy":"Running","ok":"Fine","soon":"Starting"}
def crew_state(ag):
    for s in ("wait","busy"):
        if any(a[1]==s for a in ag): return s
    return "ok" if any(a[1]=="ok" for a in ag) else "soon"
STORY={
 "Your day":("Monday agenda built: 25 open rows, 10 new from Slack, Granola and Linear. The FORGE Pod agenda joins Tuesday.",None,("Drive is not connected in the cloud, so the huddle notes doc was skipped.","Open cloud connectors")),
 "Solutions board":("62 percent evidenced, up from 33 because the sweep got wider, not because the board moved. Four approval batches wait on you; 17 Active cards still belong to people who left.",AUDIT_ASK,None),
 "Support and asks":("Quiet since 1:40 pm. The FDE digest and Linear watch start Monday.",None,None),
 "Releases":("The Dec 18 notes for Ben and Lauren are drafted, not in the Doc. Two gaps need your call first.",("2 gaps in the Dec 18 draft.",[("Drive","Send the draft to the Doc as it stands, or rerun once Drive is connected"),("Voice","Accept the hand humanizer pass, or wait for the voice profile in the cloud")]),None),
 "Harness":("The health check is running now. Drive, Data Lake and Work Memory are still outside the cloud, the one cause behind both gaps above.",None,("Five harness lines this week share one cause.","Open cloud connectors")),
}
SAIDLINE={
 "Morning agenda":"Sunday run. Agenda written, main had none. 25 Outstanding rows: 15 carried from 12/16, 10 new. The CE Initiative Session row closed against its Granola note.",
 "Board hygiene audit":"Board accuracy score 62 percent, 28 of 45 auditable Active cards evidenced, up 29 points from last week's 33. Four approval batches below. No writes made.",
 "Board hygiene":"Five gaps: 5 Active cards with their Linear work closed, 2 unstaffed, 17 with departed owners, 23 past due. Nudges drafted, nothing written to the board.",
 "CED reconcile":"455 ClickUp cards against 375 CED issues. 151 updates and 144 new issues written. Where the two disagreed the ClickUp value won.",
 "EOW release notes":"Draft for your review. Not sent, not in the Google Doc. The run fired Sunday, so the Friday date is Dec 18 and the week is Dec 14 to 18.",
 "Cloud health check":"First run. Nothing due before Monday. FDE Assignment missing in the digest channel on Dec 11, 14 and 15. Five HARNESS PROBLEM lines across four reports.",
}
def ask(card):
    t,rows=card
    return f'<div class="cg-glass ask"><div class="ask-t">{t}</div>'+''.join(f'<div class="ask-row"><span class="ask-k">{k}</span><span class="grow">{v}</span><button class="chip go">Approve</button><button class="chip">Skip</button></div>' for k,v in rows)+'<div class="ask-f t-quiet">Approve runs the agent\'s write through the connected write gate. Skip carries it to the next run.</div></div>'
def note(n):
    t,act=n
    return f'<div class="cg-glass ask note"><span class="dot wait"></span><span class="grow">{t}</span><button class="chip go">{act}</button></div>'
def pct(t):
    h,m=t.split(":"); m,ap=m.split(" "); h=int(h)%12+(12 if ap=="pm" else 0)
    return min(98,max(2,(h+int(m)/60-6)/14*100))
def nextof(ag): return min((a[4] for a in ag if a[4]), key=len)
def tile(cr,c,ag):
    s=crew_state(ag); needs=sum(a[6] for a in ag)
    runs="".join(f'<i class="run {a[1]}" style="left:{pct(a[3]):.0f}%"></i>' for a in ag if ":" in a[3])
    return f'<a class="cg-glass tile {s}" style="--crew:{c}" href="#{cr}"><div class="tile-h"><span class="t-title grow">{cr}</span><span class="marks">{"".join(cmark(c,a[1]) for a in ag)}</span></div><div class="tile-st">{dot(s)}{HEALTH[s]}{f" <b>{needs}</b>" if s=="wait" else ""}</div><div class="strip">{runs}</div><div class="strip-l t-quiet"><span>6 am</span><span>noon</span><span>8 pm</span></div><div class="tile-l">{STORY[cr][0].split(". ")[0]+"."}</div><div class="t-quiet">next {nextof(ag)}</div></a>'
def agent_line(a,c):
    n,s,_,last,nxt,prev,_=a
    if s=="soon": return f'<div class="al soon">{cmark(c,s,"sm")}<span class="al-n">{n}</span><span class="t-meta grow">starts {nxt}</span></div>'
    if s=="busy": return f'<div class="al">{cmark(c,s,"sm")}<span class="al-n">{n}</span><span class="t-meta grow"><span class="shimmer-text">{prev}</span> · step 14 · 3 min in</span><span class="t-quiet">done by {nxt}</span></div>'
    return f'<div class="al">{cmark(c,s,"sm")}<span class="al-n">{n}</span><span class="al-t grow">{SAIDLINE.get(n,prev)}</span><span class="t-quiet">{last}</span><button class="chip">Report</button></div>'
def story(cr,c,ag):
    text,card,n=STORY[cr]; last=max((a[3] for a in ag if ":" in a[3]), key=pct)
    return f'<section class="story" id="{cr}" style="--crew:{c}"><div class="story-h"><span class="marks">{"".join(cmark(c,a[1],"sm") for a in ag)}</span><span class="t-title grow">{cr}</span><button class="chip">Message crew</button></div><p class="say">{text}</p>{ask(card) if card else ""}{note(n) if n else ""}<details class="agents"{" open" if cr=="Solutions board" else ""}><summary><svg class="chev" viewBox="0 0 16 16"><path d="M6 4l4 4-4 4"/></svg>{len(ag)} agents<span class="t-quiet">last run {last} · next {nextof(ag)}</span></summary>{"".join(agent_line(a,c) for a in ag)}</details></section>'
BANNER="linear-gradient(90deg,"+",".join(f"color-mix(in srgb,{c} 55%,transparent)" for _,c,_ in CREWS)+")"
A=head("Variant A")+side()+f'''<div class="main"><div class="scroll pad"><header class="nk-page-header"><div class="nk-banner" style="background-image:{BANNER}"></div><div class="nk-page-header-row"><div><h1 class="nk-page-title">Cloud agents</h1><p class="nk-page-sub">Sun Dec 20 · {len(CREWS)} crews, {len(AGENTS)} agents · {NEEDS} things need you · read from the work vault 2 min ago</p></div><div class="nk-page-actions"><div class="seg"><span class="on">Today</span><span>This week</span></div>{ic(SRCH)}</div></div></header>
<div class="tiles">{"".join(tile(*cr) for cr in CREWS)}</div>
{"".join(story(*cr) for cr in CREWS)}</div></div></div></body></html>'''
open('variant-a.html','w',encoding='utf-8').write(A)
