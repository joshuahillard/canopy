import os, re
os.chdir(os.path.dirname(os.path.abspath(__file__)))
# Fifth pass, 2026-12-20 20:40 ET: every cloud agent is a chat thread. Its run is a message in its own words,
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
WAITING=sum(1 for a in AGENTS if a[1]=="wait")
def colorof(n): return next(c for _,c,ag in CREWS if any(a[0]==n for a in ag))
def crewof(n): return next(cr for cr,_,ag in CREWS if any(a[0]==n for a in ag))
# What each agent said, in its own words: (time, body html, ask card or None, harness line or None)
AUDIT_ASK=("4 approval batches wait on you.",[
 ("Batch 1","Move 5 complete-status cards out of Active to Done"),
 ("Batch 2","Name new owners for 10 Active cards held only by departed people, and unassigned Bamboo Health"),
 ("Batch 3","Move rows B1 to B15 to Backlog: Active with no 7-day evidence"),
 ("Batch 4","Promote B16 to B18 and create Triage card B19 for SPS Commerce")])
EOW_ASK=("2 gaps in this draft.",[
 ("Drive","The Monday board snapshot and Drive reads were not in the run"),
 ("Voice","Data Lake and voice profile are not readable from the cloud, humanizer pass done by hand")])
SAID={
 "Board hygiene audit":[("Sat Dec 13 · 1:58 pm","<p>Board accuracy score 33 percent, 15 of 45 auditable Active cards evidenced. Three approval batches below.</p>",("3 approval batches wait on you.",[("Batch 1","Move 4 complete-status cards out of Active to Done"),("Batch 2","Name owners for 8 cards held by departed people"),("Batch 3","Move rows B1 to B9 to Backlog")]),None),
  ("me","Approve batch 1. Hold the owner batch until Rosie answers on the departed list.",None,None),
  ("Sat Dec 13 · 2:04 pm","<p>Done. 4 cards moved to Done. Batch 2 held, I will carry it to the next run. Batch 3 untouched.</p>",None,None),
  ("Today · 1:57 pm","<p>Board accuracy score 62 percent (28 of 45 auditable Active cards evidenced), up 29 points from last week's 33. The jump is mostly method, Slack now swept for all 13 current assignees and Linear for 7 days, not a real board change. Completeness 37 percent: 13 of 35 worked lanes have an Active card.</p><p>Fields missing on Active: 14 no Size, 10 no start, 17 no due, 34 with no ClickUp update in 7 days. Values not inferred. No ClickUp or Linear writes made.</p>",AUDIT_ASK,"GitHub MCP refused in this cloud run, so there is no GitHub lane evidence. Slack sweep partial.")],
 "EOW release notes":[("Today · 1:49 pm","<p>Draft for your review. Not sent, not in the Google Doc. The run fired Sunday, so the Friday date is Dec 18 and the week is Dec 14 to 18.</p><ul><li>Support: Zendesk unsolved fell from 326 on Dec 14 to 24 on Dec 17. Replies go out from support@ since Dec 16.</li><li>Magi Copilot on Zendesk: the staging sidebar drafts replies from Magi. Highlander PR 21587 merged Dec 18. Five of ten journeys pass.</li><li>Dell: all five MFD language deploys are Done in DEV, Dec 15 and 16. DEV, not live.</li></ul>",EOW_ASK,None)],
 "Morning agenda":[("Today · 12:45 pm","<p>Sunday run. Agenda written to Daily-Agenda-2026-12-20.md, main had none. 25 Outstanding rows: 15 carried from 12/16, 10 new from Slack, Granola and Linear. The CE Initiative Session row closed against its Granola note.</p><p>Sent you the short change note, not the full huddle block, because Sunday is not a weekday run.</p>",None,"Google Drive connector is not in this run, so the Solutions Ops huddle notes doc could not be read.")],
 "Board hygiene":[("Today · 1:55 pm","<p>Five gaps: 5 Active cards with their Linear work closed, 2 unstaffed cards, 17 cards with departed owners, 23 past due, missing dates. Nudges drafted, nothing written to the board.</p>",None,None)],
 "CED reconcile":[("Today · 1:37 pm","<p>455 ClickUp cards against 375 CED issues. 151 updates and 144 new issues written, 191 notes. Where the two disagreed the ClickUp value won.</p>",None,None)],
 "Cloud health check":[("Today · 7:20 pm","<p>First run. Check 1 pass, nothing due before Monday. Check 2: FDE Assignment missing in the digest channel on Dec 11, 14 and 15. Check 3: five HARNESS PROBLEM lines across four reports, most of them Drive, Data Lake and Work Memory outside the clone.</p>",None,None)],
}
# Brand marks come from web/src/logos.tsx so the study never carries a second copy of the path data.
LOGOS={m.group(1):m.group(2) for m in re.finditer(r"^\s*(\w+): '(<path.*?)',\s*$", open('../../web/src/logos.tsx',encoding='utf-8').read(), re.M)}
def mark(k): return f'<svg class="mark" viewBox="0 0 24 24" fill="currentColor" fill-rule="evenodd">{LOGOS[k]}</svg>'
CM='<svg class="cm" viewBox="0 0 24 24" style="--c:{c}"><path class="leaf" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z"/><path class="leaf" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z"/><path class="bud" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z"/><rect class="stem" x="10.4" y="14.5" width="3.2" height="8" rx="1.2"/></svg>'
def cmark(c,s,size=""): return CM.format(c=c).replace('class="cm"',f'class="cm {size} {s}"'.replace("  "," "))
def ic(p): return f'<button class="ib"><svg viewBox="0 0 16 16">{p}</svg></button>'
PLUS='<path d="M8 3v10M3 8h10"/>'; SRCH='<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>'; SEND='<path d="M3 8h10M9 4l4 4-4 4"/>'; OPEN='<path d="M6 3H3v10h10v-3M9 3h4v4M13 3L7 9"/>'; CLIP='<path d="M10 5l-4.5 4.5a1.5 1.5 0 0 0 2 2L12 7a3 3 0 0 0-4-4L4 7"/>'
NAV=[("Home","M3 8l5-5 5 5v5H3z"),("Inbox","M3 9h3l1 2h2l1-2h3M3 9V4h10v5M3 9v3h10V9"),("Cloud agents","M5 12a3 3 0 0 1 0-6 4 4 0 0 1 7.5 1A2.5 2.5 0 0 1 12 12z"),("Seasons","M8 3v10M3 8h10M4.5 4.5l7 7M11.5 4.5l-7 7"),("Systems","M3 4h10v3H3zM3 9h10v3H3z"),("Forest","M8 2l3 5H5zM8 6l3 5H5zM8 11v3")]
def dot(s): return f'<span class="dot {s}"></span>'
def side(nest=False):
    s='<nav class="aw-nav"><div class="row" style="height:3rem"><span class="t-title grow" style="font-size:var(--fs-page)">Canopy</span>'+ic(SRCH)+ic(PLUS)+'</div>'
    for n,p in NAV:
        s+=f'<div class="row{" on" if n=="Cloud agents" else ""}"><svg class="fi" viewBox="0 0 16 16"><path d="{p}"/></svg><span class="n">{n}</span>{"<span class=badge>"+str(NEEDS)+"</span>" if n=="Cloud agents" else ""}</div>'
        if nest and n=="Cloud agents":
            s+='<div class="nest">'+''.join(f'<div class="row"><span class="marks">{"".join(cmark(c,a[1],"sm") for a in ag)}</span><span class="n">{cr}</span>{"<span class=badge>"+str(sum(a[6] for a in ag))+"</span>" if sum(a[6] for a in ag) else ""}</div>' for cr,c,ag in CREWS)+'</div>'
    s+='<div class="lbl">Projects</div>'+''.join(f'<div class="row"><svg class="fi" viewBox="0 0 16 16"><path d="M2 4.5h4l1.5 1.5H14v6.5H2z"/></svg><span class="n">{p}</span></div>' for p in ("canopy","work-vault","agent-rules"))
    return s+'</nav>'
def head(t): return f'<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><title>{t}</title><link rel="stylesheet" href="../../web/node_modules/@fontsource-variable/ibm-plex-sans/index.css"><link rel="stylesheet" href="../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../web/src/tokens.css"><link rel="stylesheet" href="../../web/src/ui/shimmer.css"><link rel="stylesheet" href="study.css"><link rel="stylesheet" href="page.css"></head><body><div class="field"></div><div class="app">'
def ask(card):
    t,rows=card
    return f'<div class="cg-glass ask"><div class="ask-t">{t}</div>'+''.join(f'<div class="ask-row"><span class="ask-k">{k}</span><span class="grow">{v}</span><button class="chip go">Approve</button><button class="chip">Skip</button></div>' for k,v in rows)+'<div class="ask-f t-quiet">Approve runs the agent\'s write through the connected write gate. Skip carries the batch to the next run.</div></div>'
def msg(who,body,card,harn,name,c):
    if who=="me": return f'<div class="me">{body}</div>'
    return f'<div class="msg">{cmark(c,"ok","sm")}<div class="msg-b"><div class="msg-h"><span class="t-title">{name}</span><span class="t-quiet">{who}</span></div><div class="say">{body}</div>{ask(card) if card else ""}{harness(harn)}</div></div>'
def harness(h): return f'<div class="harn">{mark("github")}<span>Harness: {h}</span></div>' if h else ''
def live(a,c): return f'<div class="msg">{cmark(c,"busy","sm")}<div class="msg-b"><div class="msg-h"><span class="t-title">{a[0]}</span><span class="t-quiet">now</span></div><div class="say t-meta"><span class="shimmer-text">{a[5]}</span> · step 14 · 3 min in · done by {a[4]}</div></div></div>'
def composer(n): return f'<div class="cg-glass composer">{ic(CLIP)}<span>Message {n}</span>{ic(SEND)}</div>'
# A: thread list beside the open thread, like the Chats column beside a chat.
def crow(a,c,on=False):
    n,s,_,last,nxt,prev,needs=a
    t=last if s!="soon" else nxt
    tail=f'<span class="badge">{needs}</span>' if needs else (dot("busy") if s=="busy" else "")
    return f'<div class="crow {s}{" on" if on else ""}">{cmark(c,s)}<div class="crow-b"><div class="crow-t"><span class="n grow{" b" if needs else ""}">{n}</span><span class="t-quiet">{t}</span></div><div class="crow-p n">{prev}</div></div>{tail}</div>'
def clist():
    s=f'<div class="clist"><div class="row" style="height:3rem"><span class="t-title grow">Cloud agents</span><span class="t-quiet">{WAITING} need you</span>{ic(SRCH)}</div>'
    for cr,c,ag in CREWS: s+=f'<div class="lbl" style="--crew:{c}"><i></i>{cr}</div>'+''.join(crow(a,c,a[0]=="Board hygiene audit") for a in ag)
    return s+'</div>'
def thread(n):
    a=next(x for x in AGENTS if x[0]==n); c=colorof(n)
    ms=''.join(('<div class="sep t-quiet">Today</div>' if w.startswith("Today") else '')+msg(w,b,k,h,n,c) for w,b,k,h in SAID[n])
    return f'''<div class="main"><div class="head">{cmark(c,a[1])}<div class="grow"><div class="t-title" style="font-size:var(--fs-title)">{n}</div><div class="t-meta">{crewof(n)} · {a[2]} · last {a[3]} · next {a[4]} · files to <b>20 Outputs/Projects/Solutions Board/Reports</b></div></div><button class="chip"><svg class="fi" viewBox="0 0 16 16">{OPEN}</svg>Open report</button><button class="chip">Run now</button><button class="chip">Pause</button></div>
<div class="scroll"><div class="msgs"><div class="sep t-quiet">Sat Dec 13</div>{ms}</div></div>{composer(n)}</div>'''
A=head("Variant A")+side()+clist()+thread("Board hygiene audit")+'</div></body></html>'
# B: one reading column of today's messages from every agent, grouped by crew. No list column.
def feed():
    out=''
    for cr,c,ag in CREWS:
        out+=f'<div class="lbl feed-l" style="--crew:{c}"><i></i>{cr}<span class="t-quiet">{sum(1 for a in ag if a[1]=="ok")} ok · {sum(1 for a in ag if a[1]=="soon")} start this week</span></div>'
        for a in ag:
            n,s,_,last,nxt,prev,needs=a
            if s=="busy": out+=live(a,c); continue
            if s=="soon": out+=f'<div class="quiet">{cmark(c,s,"sm")}<span class="t-meta">{n} starts {nxt}.</span></div>'; continue
            if n in SAID:
                w,b,k,h=SAID[n][-1]; out+=msg(w,b,k,h,n,c)
            else: out+=f'<div class="msg">{cmark(c,"ok","sm")}<div class="msg-b"><div class="msg-h"><span class="t-title">{n}</span><span class="t-quiet">Today · {last}</span></div><div class="say"><p>{prev}</p></div></div></div>'
    return out
B=head("Variant B")+side(nest=True)+f'''<div class="main"><div class="head"><div class="grow"><div class="t-title" style="font-size:var(--fs-page)">Cloud agents</div><div class="t-meta">Today, Sun Dec 20 · {len(AGENTS)} agents · {NEEDS} things need you · next fire Mon 6:00 am, Vault tests</div></div><div class="seg"><span class="on">Today</span><span>This week</span></div>{ic(SRCH)}</div>
<div class="scroll"><div class="msgs">{feed()}</div></div>{composer("all agents")}</div></div></body></html>'''
open('variant-a.html','w',encoding='utf-8').write(A); open('variant-b.html','w',encoding='utf-8').write(B)
