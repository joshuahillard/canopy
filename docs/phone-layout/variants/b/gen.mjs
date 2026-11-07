import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const P = {
  menu: 'M4 6h16M4 12h16M4 18h16', search: 'M11 3a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM21 21l-4.3-4.3', plus: 'M12 5v14M5 12h14',
  back: 'M15 18l-6-6 6-6', home: 'M3 11l9-8 9 8M5 10v10h14V10', board: 'M3 3h18v18H3zM9 3v18M15 3v18', auto: 'M13 2L4 14h7l-1 8 9-12h-7z',
  breeze: 'M3 8h11a3 3 0 1 0-3-3M3 16h15a3 3 0 1 1-3 3M3 12h8', chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13L22 12v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z', archive: 'M2 3h20v5H2zM4 8v11a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8M10 12h4',
  health: 'M22 12h-4l-3 9L9 3l-3 9H2', gear: 'M12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4', folder: 'M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z',
  clip: 'M21 11l-9 9a5 5 0 0 1-7-7l9-9a3 3 0 0 1 4 4l-9 9a1 1 0 0 1-2-2l8-8', mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 11a7 7 0 0 1-14 0M12 18v4',
  send: 'M12 19V5M5 12l7-7 7 7', term: 'M4 17l6-6-6-6M12 19h8', branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  tree: 'M12 3v6M6 21v-6a3 3 0 0 1 3-3h6a3 3 0 0 1 3 3v6M12 3a2 2 0 1 0 0 .01', x: 'M18 6L6 18M6 6l12 12', check: 'M20 6L9 17l-5-5', chev: 'M9 6l6 6-6 6',
  down: 'M6 9l6 6 6-6', stop: 'M6 6h12v12H6z', file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6', pin: 'M12 17v5M9 3h6l-1 7 4 4H6l4-4z',
  edit: 'M12 20h9M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4z', pr: 'M6 3v12M18 9v6M6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6z', bell: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  logout: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9', phone: 'M7 2h10a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM11 18h2',
  cpu: 'M5 5h14v14H5zM9 9h6v6H9zM9 1v4M15 1v4M9 19v4M15 19v4M1 9h4M1 15h4M19 9h4M19 15h4', sync: 'M21 12a9 9 0 0 1-15 6.7L3 16M3 12a9 9 0 0 1 15-6.7L21 8M21 3v5h-5M3 21v-5h5',
};
const ic = (n, cls = 'ico') => `<svg class="${cls}" viewBox="0 0 24 24"><path d="${P[n]}"/></svg>`;
const ib = (n, label, extra = '', cls = '') => `<button class="ib ${cls}" aria-label="${label}">${ic(n, '')}${extra}</button>`;
const M = { Opus: 'opus', Sonnet: 'sonnet', Codex: 'codex', Grok: 'grok', Haiku: 'haiku' };
const model = (m) => `<span class="model"><i style="--c:var(--model-${M[m]})"></i>${m}</span>`;
const dot = (k) => `<i class="dot ${k}"></i>`;
const safe = `<div class="safe"><span>9:41</span><span class="sig">MAIN-PC over Tailscale</span></div>`;
const wrap = (title, inner) => `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=440, initial-scale=1"><title>${title}</title>
<link rel="stylesheet" href="../../../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../../../web/src/tokens.css"><link rel="stylesheet" href="../../../../web/src/ui/buttons.css"><link rel="stylesheet" href="../../../../web/src/settings/settings.css"><link rel="stylesheet" href="phone.css"></head>
<body><div class="ph"><div class="dg-field"></div>${inner}</div></body></html>`;
const home = `<div class="bar glass">${ib('menu', 'Menu')}<div class="ttl">MAIN-PC<small>${dot('working')}3 working</small></div>${ib('search', 'Search')}${ib('plus', 'New chat', '', 'hot')}</div>`;
const topBack = (title, sub, right = '') => `<div class="bar glass">${ib('back', 'Back')}<div class="ttl">${title}<small>${sub}</small></div>${right}</div>`;
const col = (inner) => `<div class="col">${safe}${inner}</div>`;
const sheetBar = (title, right = '') => `<div class="bar glass">${ib('menu', 'Menu')}<div class="ttl">${title}</div>${right || ib('search', 'Search')}</div>`;

const approval = (cls = '') => `<div class="need cg-glass-sm ${cls}"><div class="hd">${dot('waiting')}<b>Bash needs approval</b><span class="meta">now</span></div>
<div class="meta">Library Nook, Sonnet, chat "Tidy inbox notes"</div><div class="cmd">git mv "00 Inbox/scan-0412.md" "10 Hub/Systems/"</div>
<div class="act"><button class="nk-btn nk-btn-default deny">Deny</button><button class="nk-btn nk-btn-primary">Allow</button></div></div>`;
const approval2 = `<div class="need cg-glass-sm"><div class="hd">${dot('waiting')}<b>Edit needs approval</b><span class="meta">2m</span></div>
<div class="meta">canopy, Opus, chat "Phone layout"</div><div class="cmd">web/src/Sidebar.tsx +18 -4</div>
<div class="act"><button class="nk-btn nk-btn-default deny">Deny</button><button class="nk-btn nk-btn-primary">Allow</button></div></div>`;
const working = `<div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)">
<div class="work">${dot('working')}<div class="tx" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="t">Phone layout</span><span class="s">canopy, editing Sidebar.tsx, 4m</span></div>${model('Opus')}</div>
<div class="work">${dot('working')}<div class="tx" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="t">Rebuild toolbar CSS</span><span class="s">canopy, running npm test, 12m</span></div>${model('Codex')}</div>
<div class="work">${dot('working')}<div class="tx" style="flex:1;min-width:0;display:flex;flex-direction:column;gap:2px"><span class="t">Sync wiki index</span><span class="s">agent-rules, reading, 1m</span></div>${model('Grok')}</div></div>`;
const tree = (sel = '') => `<div class="cg-glass-sm" style="border-radius:var(--radius-m);border:1px solid var(--border);overflow:hidden">
<div class="proj">${ic('folder')}canopy<span class="n">5 chats</span></div>
<div class="rows"><div class="r sub ${sel}">${dot('working')}<div class="tx"><span class="t">Phone layout</span><span class="s">feat/phone-access, 4m</span></div>${model('Opus')}</div>
<div class="r sub">${dot('working')}<div class="tx"><span class="t">Rebuild toolbar CSS</span><span class="s">board-next, 12m</span></div>${model('Codex')}</div>
<div class="r sub">${dot('done')}<div class="tx"><span class="t">Token check</span><span class="s">done, 1h</span></div>${model('Haiku')}</div></div>
<div class="proj" style="border-top:1px solid var(--border)">${ic('folder')}Library Nook<span class="n">3 chats</span></div>
<div class="rows"><div class="r sub">${dot('waiting')}<div class="tx"><span class="t">Tidy inbox notes</span><span class="s">waiting on you, now</span></div>${model('Sonnet')}</div>
<div class="r sub">${dot('idle')}<div class="tx"><span class="t">Hub index pass</span><span class="s">idle, yesterday</span></div>${model('Sonnet')}</div></div>
<div class="proj" style="border-top:1px solid var(--border)">${ic('folder')}two-pc<span class="n">2 chats</span></div>
<div class="rows"><div class="r sub">${dot('idle')}<div class="tx"><span class="t">Hotspot task fix</span><span class="s">idle, 2d</span></div>${model('Codex')}</div></div>
<div class="proj" style="border-top:1px solid var(--border)">${ic('folder')}agent-rules<span class="n">2 chats</span></div>
<div class="rows"><div class="r sub">${dot('working')}<div class="tx"><span class="t">Sync wiki index</span><span class="s">main, 1m</span></div>${model('Grok')}</div></div></div>`;

const homeBody = `<div class="scroll"><div class="sec">${ic('bell', 'ico" style="width:16px;height:16px')}Needs you<span class="n">2 approvals</span></div>${approval()}${approval2}
<div class="sec">Working now<span class="n">3 chats</span></div>${working}<div class="sec">Projects<span class="n">4</span></div>${tree()}</div>`;

const navItems = [['home', 'Home', ''], ['search', 'Search', ''], ['board', 'Board', ''], ['auto', 'Automations', ''], ['breeze', 'Breeze', ''], ['chat', 'Chats', ''], ['inbox', 'Inbox', '<span class="tag">4</span>'], ['archive', 'Archive', ''], ['health', 'Health', ''], ['gear', 'Settings', '']];
const drawer = `<div class="scrim"></div><div class="drawer nk-overlay"><div class="proj" style="padding:4px 12px 10px;font-size:var(--fs-page)">Canopy</div>
${navItems.map(([i, l, n], k) => `<div class="navi ${k === 0 ? 'on' : ''}">${ic(i)}${l}${n ? `<span class="n">${n}</span>` : ''}</div>`).join('')}
<hr><div class="navi">${ic('lock')}Lock now</div><div style="flex:1"></div><div class="meta" style="padding:0 12px">${dot('done').replace('class="dot', 'style="display:inline-block;margin-right:8px" class="dot')}MAIN-PC, v0.3.13</div></div>`;

const chatMsgs = (extra = '') => `<div class="msgs">
<div class="you">Make the sidebar usable on my phone. One page, no tabs.</div>
<div class="ai"><p>I read <code>Sidebar.tsx</code> and <code>Home.tsx</code>. The nav can become a drawer and the project tree can sit under a needs you strip.</p></div>
<div class="step">${ic('file')}<span class="nm">Read</span><span class="arg">web/src/Sidebar.tsx</span>${ic('check')}</div>
<div class="step">${ic('file')}<span class="nm">Grep</span><span class="arg">aw-nav</span>${ic('check')}</div>
<div class="step">${ic('edit')}<span class="nm">Edit</span><span class="arg">web/src/phone/Drawer.tsx</span>${ic('check')}</div>
<div class="ai"><p>The drawer opens from the left and keeps the same ten entries. Next I will wire the back button.</p></div>${extra}</div>`;
const prStrip = `<div class="pr cg-glass-sm" style="border:1px solid var(--border)">${ic('branch')}<span class="mono">feat/phone-access</span><span class="grow"></span><span class="tag">PR #52 draft</span><span class="tag" style="color:var(--done)">CI green</span></div>`;
const compose = (state = 'idle', m = 'Opus') => `<div class="comp cg-glass"><div class="in ${state === 'idle' ? 'ph-t' : ''}">${state === 'idle' ? 'Message ' + m : 'Also keep the Allow button above the fold<span class="caret"></span>'}</div>
<div class="tools">${ib('clip', 'Attach')}${ib('mic', 'Voice')}<span class="chip">${model(m)}${ic('down', 'ico" style="width:14px;height:14px')}</span><span class="ctx"><span class="meter"><i style="width:42%"></i></span>42%</span><span class="grow"></span>${ib('send', 'Send', '', 'hot')}</div></div>`;

const files = {};
files['01-home-needs-you'] = col(home + homeBody);
files['02-drawer'] = col(home + homeBody) + drawer;
files['03-chat'] = col(topBack('Phone layout', `${dot('working')}canopy, Opus`, ib('tree', 'Agents and files')) + prStrip + chatMsgs() + compose());
files['04-composer'] = col(topBack('Phone layout', `${dot('working')}canopy, Opus`, ib('tree', 'Agents and files')) + `<div class="msgs" style="max-height:140px"><div class="ai"><p>The drawer opens from the left and keeps the same ten entries. Next I will wire the back button.</p></div></div>` +
  `<div class="cg-glass" style="margin:0 8px;border-radius:var(--radius-m);border:1px solid var(--border);padding:6px"><div class="sec" style="padding:6px 10px 2px">Model</div>
  ${[['Opus','Plans and hard edits'],['Sonnet','Fast everyday work'],['Codex','Tests and refactors'],['Grok','Long reads and review']].map(([m, d], k) => `<div class="r" style="min-height:48px;padding:4px 10px">${model(m).replace('class="model"','class="model" style="font-size:var(--ph-body);color:var(--text);min-width:84px"')}<span class="meta" style="flex:1">${d}</span>${k === 0 ? ic('check', 'ico" style="color:var(--accent)') : ''}</div>`).join('')}
  <div class="seg" style="margin:6px 4px 4px"><button aria-selected="true">Queue</button><button aria-selected="false">Steer</button></div>
  <div class="meta" style="padding:2px 10px 6px">Queue sends when Opus finishes. Steer interrupts now.</div></div>` +
  compose('typing') + `<div class="kb">Keyboard area</div>`);
files['05-approval'] = col(topBack('Tidy inbox notes', `${dot('waiting')}Library Nook, Sonnet`, ib('tree', 'Agents and files')) + `<div class="msgs">
<div class="you">Move the scan notes out of the inbox into the systems hub.</div>
<div class="ai"><p>I found 6 scan notes. I will move them one at a time so you can check each.</p></div>
<div class="step">${ic('file')}<span class="nm">Glob</span><span class="arg">00 Inbox/scan-*.md</span>${ic('check')}</div>
${approval()}<div class="meta" style="text-align:center">Also in Needs you on Home. Allow or Deny works from either place.</div></div>` + compose('idle', 'Sonnet'));
files['06-new-chat'] = col(`<div class="bar glass">${ib('x', 'Close')}<div class="ttl">New chat</div><span style="width:44px"></span></div><div class="scroll">
<div class="field"><label>Project</label><div class="fld cg-glass-sm">${ic('folder')}<span class="grow">canopy</span>${ic('down')}</div></div>
<div class="field"><label>Recent</label><div style="display:flex;gap:8px;flex-wrap:wrap"><span class="chip" aria-pressed="true">canopy</span><span class="chip">Library Nook</span><span class="chip">two-pc</span><span class="chip">agent-rules</span></div></div>
<div class="field"><label>Model</label><div class="seg">${['Opus', 'Sonnet', 'Codex', 'Grok'].map((m, k) => `<button aria-selected="${k === 0}">${m}</button>`).join('')}</div></div>
<div class="field"><label>Branch</label><div class="fld cg-glass-sm">${ic('branch')}<span class="grow mono" style="font-size:var(--fs-meta)">feat/phone-access</span>${ic('down')}</div></div>
<div class="field"><label>Prompt</label><div class="fld cg-glass-sm" style="align-items:flex-start;min-height:150px;color:var(--text)">Check the Stack layout against the settings rows and list anything that drifts.<span class="caret"></span></div></div>
<div class="act" style="margin-top:auto"><button class="nk-btn nk-btn-default">${ic('clip', 'ico" style="width:18px;height:18px')}Attach</button><button class="nk-btn nk-btn-primary" style="flex:2">Start chat</button></div></div>`);
const bcard = (t, d, br, ch, age, st) => `<article class="card cg-glass-sm"><h3>${t}</h3><p>${d}</p><div class="foot">${ic('branch', 'ico" style="width:14px;height:14px')}<span class="mono">${br}</span><span class="tag">${ch}</span><span style="margin-left:auto">${age}</span></div>
<div class="rows" style="margin:0 -14px -6px">${st}</div></article>`;
const cr = (d, t, m) => `<div class="r" style="min-height:44px;padding:4px 14px">${dot(d)}<div class="tx"><span class="t" style="font-size:var(--ph-sub)">${t}</span></div>${model(m)}</div>`;
files['07-board'] = col(sheetBar('Board', ib('plus', 'Add card')) + `<div class="scroll" style="padding-top:10px"><div class="seg" role="tablist">${['To do 4', 'Doing 3', 'Waiting 2', 'Done 5'].map((x, k) => `<button aria-selected="${k === 1}">${x}</button>`).join('')}</div>
<div class="sec">Doing<span class="n">3 cards, swipe for the next column</span></div>
${bcard('Board toolbar alignment', 'Match Settings: one control height, one icon box.', 'board-next', '3 chats', '12m', cr('working', 'Rebuild toolbar CSS', 'Codex') + cr('working', 'Menu rows audit', 'Sonnet') + cr('done', 'Token check', 'Haiku'))}
${bcard('Archive panel filters', 'Date range and project filter for archived cards.', 'feat/archive-filters', '1 chat', '1h', cr('working', 'Filter state hook', 'Opus'))}
${bcard('Phone layout', 'Pick one of two phone layouts and ship it.', 'feat/phone-access', '1 chat', '4m', cr('working', 'Phone layout', 'Opus'))}
<div class="dots"><i></i><i class="on"></i><i></i><i></i></div></div>`);
const inb = (src, t, s, tag, unread) => `<div class="r">${unread ? dot('waiting') : '<i class="dot" style="opacity:0"></i>'}<div class="tx"><span class="t">${t}</span><span class="s">${src} ${s}</span></div><span class="tag">${tag}</span></div>`;
files['08-inbox'] = col(sheetBar('Inbox') + `<div class="scroll" style="padding-top:10px"><div class="seg"><button aria-selected="true">All 4</button><button aria-selected="false">GitHub 2</button><button aria-selected="false">Linear 2</button></div>
<div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)">
${inb('GitHub', 'PR #52 review requested', 'canopy, 4m', 'Review', 1)}${inb('GitHub', 'CI failed on release v0.3.13', 'canopy, 2h', 'CI', 1)}${inb('Linear', 'CAN-212 Phone layout choice', 'assigned to you, 3h', 'Todo', 1)}${inb('Linear', 'CAN-208 Theme picker fix', 'comment from Ben, yesterday', 'Done', 0)}</div>
<div class="sec">Ask Claude about an item</div><div class="fld cg-glass-sm"><span class="grow" style="color:var(--text-3)">Summarize PR #52</span>${ic('send')}</div></div>`);
files['09-automations'] = col(sheetBar('Automations', ib('plus', 'New automation')) + `<div class="scroll" style="padding-top:10px"><div class="seg"><button aria-selected="true">Automations</button><button aria-selected="false">Breeze</button></div>
<div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)">
<div class="r">${ic('auto')}<div class="tx"><span class="t">Morning repo check</span><span class="s">Weekdays 7:30, agent-rules, Sonnet</span></div><span class="toggle"></span></div>
<div class="r">${ic('auto')}<div class="tx"><span class="t">Nightly vault snapshot</span><span class="s">Daily 23:00, Library Nook, Haiku</span></div><span class="toggle"></span></div>
<div class="r">${ic('auto')}<div class="tx"><span class="t">Release notes draft</span><span class="s">On tag, canopy, Opus</span></div><span class="toggle off"></span></div></div>
<div class="sec">${ic('breeze', 'ico" style="width:16px;height:16px')}Breeze, running now</div>
<div class="card cg-glass-sm"><h3>Hourly PR watch</h3><p>Checks open PRs on canopy and two-pc, then posts a summary here.</p><div class="foot">${dot('working')}Last run 12m ago<span class="tag">Next 48m</span>${model('Sonnet')}</div>
<div class="act"><button class="nk-btn nk-btn-default">Run now</button><button class="nk-btn nk-btn-default">Pause</button></div></div></div>`);
files['10-agent-tree'] = col(topBack('Phone layout', `${dot('working')}canopy, Opus`, ib('tree', 'Agents and files')) + prStrip + chatMsgs()) + `<div class="scrim"></div><div class="sheet nk-overlay"><div class="grab"></div>
<div class="seg"><button aria-selected="true">Agents</button><button aria-selected="false">Files</button><button aria-selected="false">Changes</button></div>
<div class="rows"><div class="r">${dot('working')}<div class="tx"><span class="t">Phone layout, lead</span><span class="s">Opus, editing Drawer.tsx</span></div>${model('Opus')}</div>
<div class="r sub">${dot('working')}<div class="tx"><span class="t">Drawer builder</span><span class="s">Sonnet, 3 files, 2m</span></div>${model('Sonnet')}</div>
<div class="r sub">${dot('done')}<div class="tx"><span class="t">Token check</span><span class="s">Haiku, done</span></div>${model('Haiku')}</div>
<div class="r sub">${dot('waiting')}<div class="tx"><span class="t">Review pass</span><span class="s">Grok, waiting on a read</span></div>${model('Grok')}</div></div>
<div class="act"><button class="nk-btn nk-btn-default">${ic('stop', 'ico" style="width:18px;height:18px')}Stop all</button><button class="nk-btn nk-btn-primary">Open Flow</button></div></div>`;
files['11-search'] = col(`<div class="bar glass">${ib('back', 'Back')}<div class="fld" style="flex:1;border:0;background:transparent;padding:0">${ic('search')}<span class="grow">phone<span class="caret"></span></span></div>${ib('x', 'Clear')}</div><div class="scroll" style="padding-top:10px"><div style="display:flex;gap:8px;overflow:hidden"><span class="chip" aria-pressed="true">All</span><span class="chip">Chats</span><span class="chip">Cards</span><span class="chip">Files</span></div>
<div class="sec">Chats</div><div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)"><div class="r">${dot('working')}<div class="tx"><span class="t">Phone layout</span><span class="s">canopy, Opus</span></div></div><div class="r">${dot('idle')}<div class="tx"><span class="t">Phone number format</span><span class="s">two-pc, Codex</span></div></div></div>
<div class="sec">Cards</div><div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)"><div class="r">${ic('board')}<div class="tx"><span class="t">Phone layout</span><span class="s">Doing, feat/phone-access</span></div></div></div>
<div class="sec">Files</div><div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)"><div class="r">${ic('file')}<div class="tx"><span class="t">phone.css</span><span class="s">docs/phone-layout/variants/b</span></div></div><div class="r">${ic('file')}<div class="tx"><span class="t">Drawer.tsx</span><span class="s">web/src/phone</span></div></div></div></div><div class="kb">Keyboard area</div>`);
files['12-terminal'] = col(topBack('Terminal', 'canopy, MAIN-PC', ib('plus', 'New tab')) + `<div class="term"><span class="d">Last login: Sat Nov 7 09:12</span><br><span class="p">josh@MAIN-PC</span> <span class="d">~/Developer/canopy</span><br><span class="p">$</span> npm test<br><span class="d">&gt; node --test server/*.test.mjs</span><br><span class="d">ok 412 - lane start</span><br><span class="d">ok 413 - platform paths</span><br><span class="e">not ok 414 - phone token expiry</span><br><span class="d">  expected 401, got 200</span><br><span class="p">$</span> git status -sb<br><span class="d">## feat/phone-access</span><br><span class="d"> M web/src/Sidebar.tsx</span><br><span class="p">$</span> <span class="caret"></span></div>
<div class="keys"><button>Esc</button><button>Tab</button><button>Ctrl</button><button>↑</button><button>↓</button><button>←</button><button>→</button></div><div class="kb">Keyboard area</div>`);
files['13-home-stats'] = col(home + `<div class="scroll"><div class="seg"><button aria-selected="false">Needs you</button><button aria-selected="true">Stats</button></div><div class="sec">Today on MAIN-PC</div>
<div class="grid2"><div class="tile cg-glass-sm"><span class="meta">Tokens</span><span class="big">1.8M</span><span class="quiet">Opus 61%, Sonnet 27%</span></div><div class="tile cg-glass-sm"><span class="meta">Commits</span><span class="big">23</span><span class="quiet">across 4 projects</span></div>
<div class="tile cg-glass-sm"><span class="meta">Chats</span><span class="big">11</span><span class="quiet">3 working</span></div><div class="tile cg-glass-sm"><span class="meta">Usage</span><span class="big">64%</span><span class="quiet">resets in 2h 10m</span></div></div>
<div class="tile cg-glass-sm"><span class="meta">Tokens, last 7 days</span><div class="spark">${[30, 48, 36, 62, 54, 80, 70].map((h) => `<i style="height:${h}%"></i>`).join('')}</div><div class="foot"><span>Mon</span><span style="margin-left:auto">Today</span></div></div>
<div class="tile cg-glass-sm"><span class="meta">Commits by project</span>${[['canopy', 14], ['agent-rules', 5], ['Library Nook', 3], ['two-pc', 1]].map(([n, c]) => `<div class="foot" style="font-size:var(--fs-meta)"><span style="width:96px;color:var(--text)">${n}</span><span class="meter" style="flex:1;width:auto"><i style="width:${c * 7}%"></i></span><span>${c}</span></div>`).join('')}</div></div>`);
files['14-settings'] = col(sheetBar('Settings') + `<div class="scroll" style="padding-top:10px"><div class="pv-card"><div class="pv-row">${ic('phone')}<div class="tx" style="flex:1"><div style="font-size:var(--ph-body)">PC name</div><div class="meta">Shown at the top of Home</div></div><span class="meta">MAIN-PC</span></div>
<div class="pv-row">${ic('cpu')}<div style="flex:1"><div style="font-size:var(--ph-body)">Connection</div><div class="meta">Tailscale, main-pc.tail1a2b.ts.net</div></div>${dot('done')}</div>
<div class="pv-row">${ic('lock')}<div style="flex:1"><div style="font-size:var(--ph-body)">Face ID</div><div class="meta">Ask when the app opens</div></div><span class="toggle"></span></div>
<div class="pv-row">${ic('bell')}<div style="flex:1"><div style="font-size:var(--ph-body)">Notify for approvals</div><div class="meta">Push when a chat waits on you</div></div><span class="toggle"></span></div></div>
<div class="pv-card"><div class="pv-row">${ic('gear')}<div style="flex:1;font-size:var(--ph-body)">Desktop settings</div>${ic('chev')}</div><div class="pv-row">${ic('sync')}<div style="flex:1"><div style="font-size:var(--ph-body)">Updates</div><div class="meta">v0.3.13, up to date</div></div></div></div>
<button class="nk-btn nk-btn-default" style="width:100%">${ic('lock', 'ico" style="width:18px;height:18px')}Lock now</button><button class="nk-btn nk-btn-default deny" style="width:100%">${ic('logout', 'ico" style="width:18px;height:18px')}Sign out of this phone</button></div>`);
files['15-archive-health'] = col(sheetBar('Archive and Health') + `<div class="scroll" style="padding-top:10px"><div class="seg"><button aria-selected="true">Archive</button><button aria-selected="false">Health</button></div>
<div class="sec">Archive<span class="n">Filter: all projects</span></div><div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)">
<div class="r">${ic('archive')}<div class="tx"><span class="t">Hotspot task fix</span><span class="s">two-pc, Codex, 3d</span></div><span class="tag">Restore</span></div>
<div class="r">${ic('archive')}<div class="tx"><span class="t">Hub index pass</span><span class="s">Library Nook, Sonnet, 5d</span></div><span class="tag">Restore</span></div>
<div class="r">${ic('archive')}<div class="tx"><span class="t">Release v0.3.12</span><span class="s">canopy, Opus, 1w</span></div><span class="tag">Restore</span></div></div>
<div class="sec">Health<span class="n">MAIN-PC</span></div><div class="cg-glass-sm rows" style="border-radius:var(--radius-m);border:1px solid var(--border)">
<div class="r">${dot('done')}<div class="tx"><span class="t">Server</span><span class="s">Up 2d 4h, port 8790</span></div></div>
<div class="r">${dot('done')}<div class="tx"><span class="t">Claude, Codex, Cursor, Grok</span><span class="s">All four signed in</span></div></div>
<div class="r">${dot('waiting')}<div class="tx"><span class="t">Disk</span><span class="s">C: 91% used</span></div></div>
<div class="r">${dot('done')}<div class="tx"><span class="t">Tailscale</span><span class="s">Connected, 12 ms</span></div></div></div></div>`);

for (const [name, inner] of Object.entries(files)) writeFileSync(join(here, name + '.html'), wrap(name, inner));
console.log(Object.keys(files).length + ' files');
