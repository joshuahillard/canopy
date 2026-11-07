// Generates the 15 static screens for Variant A. Run: node build.mjs (from this folder).
import { writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));

const P = {
  alert: 'M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0',
  chat: 'M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z',
  board: 'M3 5h18v14H3zM9 5v14M15 5v14',
  inbox: 'M22 12h-6l-2 3h-4l-2-3H2M5.5 5h13l3.5 7v6a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2v-6z',
  more: 'M5 12h.01M12 12h.01M19 12h.01',
  back: 'M15 18l-6-6 6-6',
  chev: 'M9 18l6-6-6-6',
  plus: 'M12 5v14M5 12h14',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16zM21 21l-4.3-4.3',
  clip: 'M21 12.5l-8.5 8.5a5.5 5.5 0 0 1-8-7.5L13 5a3.5 3.5 0 0 1 5 5l-8.5 8.5a1.5 1.5 0 0 1-2-2L15 9',
  mic: 'M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3zM19 10v2a7 7 0 0 1-14 0v-2M12 19v3',
  send: 'M12 19V5M5 12l7-7 7 7',
  term: 'M4 17l6-6-6-6M12 19h8',
  tree: 'M6 3v6M6 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM18 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6zM6 15v3a3 3 0 0 0 3 3h3M18 15v-3a3 3 0 0 0-3-3h-3',
  bolt: 'M13 2L3 14h8l-1 8 10-12h-8z',
  home: 'M3 11l9-8 9 8M5 10v10h14V10',
  archive: 'M3 4h18v4H3zM5 8v11a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8M10 12h4',
  heart: 'M20.8 5.6a5.5 5.5 0 0 0-7.8 0L12 6.7l-1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 22l8.8-8.6a5.5 5.5 0 0 0 0-7.8z',
  gear: 'M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 0 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 0 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 0 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 0 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z',
  lock: 'M5 11h14v10H5zM8 11V7a4 4 0 0 1 8 0v4',
  check: 'M20 6L9 17l-5-5',
  x: 'M18 6L6 18M6 6l12 12',
  wrench: 'M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.8-3.8a6 6 0 0 1-7.9 7.9l-6.9 6.9a2.1 2.1 0 0 1-3-3l6.9-6.9a6 6 0 0 1 7.9-7.9z',
  branch: 'M6 3v12M18 9a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM6 21a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM18 9a9 9 0 0 1-9 9',
  clock: 'M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20zM12 6v6l4 2',
  pin: 'M12 17v5M9 3h6l-1 7 3 3H7l3-3z',
  down: 'M6 9l6 6 6-6',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6',
  out: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4M16 17l5-5-5-5M21 12H9',
  refresh: 'M21 12a9 9 0 1 1-3-6.7L21 8M21 3v5h-5',
  stop: 'M6 6h12v12H6z',
  ext: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6M15 3h6v6M10 14L21 3',
};
const ic = (n, s) => `<svg viewBox="0 0 24 24"${s ? ` style="width:${s}px;height:${s}px"` : ''}><path d="${P[n]}"/></svg>`;
const MC = { Opus: 'var(--model-opus)', Sonnet: 'var(--model-sonnet)', Codex: 'var(--model-codex)', Grok: 'var(--model-grok)' };
const md = (m) => `<span class="md"><i style="--c:${MC[m]}"></i>${m}</span>`;

const TABS = [['needs', 'Needs you', 'alert', 3], ['chats', 'Chats', 'chat'], ['board', 'Board', 'board'], ['inbox', 'Inbox', 'inbox', 5], ['more', 'More', 'more']];
const tabbar = (sel) => `<nav class="tabbar glass" role="tablist">${TABS.map(([k, l, i, b]) => `<button class="tab" role="tab" aria-selected="${k === sel}">${ic(i)}${l}${b ? `<span class="bd">${b}</span>` : ''}</button>`).join('')}</nav><div class="home"></div>`;
const status = `<div class="status"><span>9:41</span><span class="r">Tailscale<svg viewBox="0 0 24 24" style="width:16px;height:16px"><path d="M2 20h.01M7 20v-4M12 20v-8M17 20V8M22 20V4"/></svg></span></div>`;
const hdr = (title, o = {}) => `<header class="hdr cg-glass">${o.back ? `<button class="ib" aria-label="Back">${ic('back')}</button>` : ''}<div class="t"><h1${o.sm ? ' class="sm"' : ''}>${title}</h1><div class="pc"><i></i>${o.sub || 'MAIN-PC'}</div></div>${o.right || ''}</header>`;
const seg = (items, sel) => `<div class="seg" role="tablist">${items.map((t, i) => `<button role="tab" aria-selected="${i === sel}">${t}</button>`).join('')}</div>`;
const row = ({ icon, t, s, end, dot, danger, chev = true }) => `<div class="row${danger ? ' danger' : ''}">${dot ? `<span class="dot ${dot}"></span>` : icon ? `<span class="ic">${ic(icon)}</span>` : ''}<div class="tx"><b>${t}</b>${s ? `<span>${s}</span>` : ''}</div>${end ? `<span class="end">${end}</span>` : ''}${chev ? `<span class="chev">${ic('chev', 16)}</span>` : ''}</div>`;
const page = (file, title, inner, extra = '') => ({ file, html: `<!doctype html><html lang="en" data-theme="dark"><head><meta charset="utf-8"><meta name="viewport" content="width=440,initial-scale=1"><title>${title}, Variant A</title>
<link rel="stylesheet" href="../../../board-next/variants/fonts.css"><link rel="stylesheet" href="../../../../web/src/ui/tokens.css"><link rel="stylesheet" href="../../../../web/src/tokens.css"><link rel="stylesheet" href="../../../../web/src/ui/buttons.css"><link rel="stylesheet" href="../../../../web/src/settings/settings.css"><link rel="stylesheet" href="phone.css"></head>
<body><div class="phone">${status}${inner}${extra}</div></body></html>` });
const tabPage = (file, title, sel, body, o = {}) => page(file, title, `${hdr(title, o)}<main class="body">${body}</main>${tabbar(sel)}`, o.extra || '');

const pages = [];

// 01 Needs you
pages.push(tabPage('01-needs-you', 'Needs you', 'needs', `
<div class="sec">Approvals</div>
<article class="card cg-glass warn"><div class="top"><span class="dot q"></span><h3>Run npm test</h3><span style="flex:1"></span>${md('Opus')}</div><p>canopy, Bash, 2 min ago</p><div class="code mono">npm --prefix web run typecheck &amp;&amp; npm test</div><div class="btns"><button class="nk-btn nk-btn-default warnbtn">Deny</button><button class="nk-btn nk-btn-primary">Allow</button></div></article>
<article class="card cg-glass warn"><div class="top"><span class="dot q"></span><h3>Edit scripts/sync.ps1</h3><span style="flex:1"></span>${md('Codex')}</div><p>two-pc, Edit, 9 min ago, 14 lines changed</p><div class="btns"><button class="nk-btn nk-btn-default warnbtn">Deny</button><button class="nk-btn nk-btn-primary">Allow</button></div></article>
<div class="sec">Questions</div>
<article class="card cg-glass"><div class="top"><span class="dot q"></span><h3>Which hook should stay?</h3><span style="flex:1"></span>${md('Sonnet')}</div><p>agent-rules, 31 min ago. Two hooks block the same commit step.</p><button class="nk-btn nk-btn-default tall">Open chat</button></article>
<div class="sec">Finished</div>
<div class="list pv-card">${row({ dot: 'd', t: 'Organized 12 inbox notes', s: 'Library Nook, Grok, 1h ago', end: '' })}${row({ dot: 'd', t: 'Release notes for 0.3.13', s: 'canopy, Sonnet, 3h ago', end: '' })}</div>`));

// 02 Chats
pages.push(tabPage('02-chats', 'Chats', 'chats', `
<label class="field">${ic('search', 18)}<span style="color:var(--text-3)">Search chats</span></label>
${seg(['All', 'Working 2', 'Unread 3'], 0)}
<div class="sec">${ic('pin', 12)} Pinned</div>
<div class="list pv-card">${row({ dot: 'w', t: 'Phone layout variants', s: 'canopy, Opus, working', end: '<span class="badge">2</span>' })}${row({ dot: 'q', t: 'Which hook should stay?', s: 'agent-rules, Sonnet, waiting for you', end: '2m' })}</div>
<div class="sec">canopy</div>
<div class="list pv-card">${row({ dot: 'w', t: 'Board toolbar alignment', s: 'Sonnet, working', end: '12m' })}${row({ dot: 'd', t: 'Archive panel filters', s: 'Codex, done', end: '1h' })}</div>
<div class="sec">Library Nook</div>
<div class="list pv-card">${row({ dot: 'd', t: 'Organize inbox notes', s: 'Grok, done', end: '<span class="badge">1</span>' })}${row({ dot: 'i', t: 'Hub index cleanup', s: 'Sonnet, idle', end: 'yesterday' })}</div>
<div class="sec">two-pc</div>
<div class="list pv-card">${row({ dot: 'q', t: 'Sync script rewrite', s: 'Codex, needs approval', end: '9m' })}</div>`,
  { right: `<button class="ib" aria-label="New chat">${ic('plus')}</button>`, extra: `<div class="toast cg-glass-sm"><span style="color:var(--done)">${ic('check', 18)}</span><span style="flex:1;font-size:var(--p-body)">Canopy updated to 0.3.13</span><span style="color:var(--accent-text)">What's new</span></div>` }));

// shared chat body
const chatMsgs = `
<div class="bub u">Draft the phone layout, tabs version first. Keep the desktop tokens.</div>
<div class="bub a">I read DESIGN.md and the board variant. The tab bar goes at the bottom, five tabs, glass header on each page.</div>
<div class="step cg-glass-sm"><span class="ok">${ic('check')}</span><b>Read</b><span class="mono">DESIGN.md</span></div>
<div class="step cg-glass-sm"><span class="ok">${ic('check')}</span><b>Read</b><span class="mono">web/src/Sidebar.tsx</span></div>
<div class="step cg-glass-sm"><span class="ok">${ic('check')}</span><b>Write</b><span class="mono">docs/phone-layout/variants/a/phone.css</span></div>
<div class="bub a">Fifteen screens are next. I will render each at 440 by 956 and check for text under 11.5 px.</div>`;
const tray = (extra = '') => `<div class="tray cg-glass-sm"><span class="dot w"></span><div style="flex:1;min-width:0"><b style="font-weight:var(--fw-medium)">Working</b><div class="meta">Writing 06-new-chat.html${extra}</div></div><button class="ib" aria-label="Stop">${ic('stop', 18)}</button></div>`;
const chatHdr = (o = {}) => hdr('Phone layout variants', { back: true, sm: true, sub: 'MAIN-PC, canopy, Opus', right: `<span class="pill"><span class="ctx"><i></i></span>62%</span><button class="ib" aria-label="Chat menu">${ic('more')}</button>` });
const comp = (on, kb) => `<div class="comp cg-glass"><div class="in${on ? ' on' : ''}">${on ? 'Add the Breeze list under Automations<span style="color:var(--accent-text)">|</span>' : 'Message Opus'}</div><div class="bar"><button class="ib" aria-label="Attach">${ic('clip')}</button><button class="pill">${md('Opus').replace('md', 'md')} ${ic('down')}</button><button class="ib" aria-label="Voice">${ic('mic')}</button><span style="flex:1"></span>${kb ? `<span class="seg" style="padding:2px;border:0"><button aria-selected="false" style="height:36px;padding:0 10px;display:grid;place-items:center">Queue</button><button aria-selected="true" style="height:36px;padding:0 10px;display:grid;place-items:center">Steer</button></span>` : ''}<button class="send" aria-label="Send">${ic('send')}</button></div></div>`;

// 03 Chat
pages.push(page('03-chat', 'Chat', `${chatHdr()}<main class="body">${chatMsgs}<span style="flex:1"></span>${tray(', 4 min')}</main>${comp(false)}<div class="home"></div>`));

// 04 Composer focused
pages.push(page('04-composer', 'Composer', `${chatHdr()}<main class="body">${chatMsgs.split('<div class="step').slice(0, 1).join('')}<div class="bub a">Fifteen screens are next.</div><span style="flex:1"></span></main>${comp(true, true)}<div class="kbd">Keyboard area</div>`,
  `<div class="pop cg-glass-sm" style="left:56px;bottom:520px;width:230px"><div class="sec" style="padding:10px 16px 0">Model</div>${['Opus', 'Sonnet', 'Codex', 'Grok'].map((m, i) => `<div class="row" style="min-height:var(--p-tap)"><div class="tx"><b>${m}</b></div>${i === 0 ? `<span style="color:var(--accent-text)">${ic('check', 18)}</span>` : ''}</div>`).join('')}</div>`));

// 05 Approval sheet
pages.push(page('05-approval', 'Approval', `${chatHdr()}<main class="body">${chatMsgs}<span style="flex:1"></span></main>`,
  `<div class="scrim"></div><section class="sheet nk-overlay"><div class="grab"></div><div style="display:flex;align-items:center;gap:var(--space-3)"><span class="ic" style="width:36px;height:36px;border-radius:var(--radius);display:grid;place-items:center;background:var(--glass-fill);border:1px solid var(--glass-edge);color:var(--waiting)">${ic('wrench', 18)}</span><div style="flex:1"><h2>Opus wants to run a command</h2><div class="meta">Tool: Bash, in canopy on MAIN-PC</div></div></div>
<div class="code mono">npm --prefix web run typecheck &amp;&amp; npm test</div>
<p class="meta">Runs in C:/Users/joshb/Developer/worktrees/canopy/feat-phone-access. Asked 2 min ago.</p>
<div class="btns"><button class="nk-btn nk-btn-default warnbtn">Deny</button><button class="nk-btn nk-btn-primary">Allow</button></div>
<button class="nk-btn nk-btn-default tall">Allow for this chat</button></section>`));

// 06 New chat
pages.push(page('06-new-chat', 'New chat', `${hdr('New chat', { right: `<button class="nk-btn nk-btn-default" style="margin:0;height:var(--p-tap);padding:0 14px;font-size:var(--p-body)">Cancel</button>` })}<main class="body">
<div class="sec">Project</div>
<div class="list pv-card">${[['canopy', 'Documents/Personal/canopy', 1], ['Library Nook', 'Documents/Library Nook', 0], ['two-pc', 'Documents/Personal/two-pc', 0], ['agent-rules', '~/agent-rules', 0]].map(([t, s, on]) => row({ icon: 'branch', t, s, chev: false, end: on ? `<span style="color:var(--accent-text)">${ic('check', 18)}</span>` : '' })).join('')}</div>
<div class="sec">Model</div>
${seg(['Opus', 'Sonnet', 'Codex', 'Grok'], 0)}
<div class="sec">Prompt</div>
<div class="area">Add a phone settings page with the PC name, Lock now and Sign out.<span style="color:var(--accent-text)">|</span></div>
<span style="flex:1"></span>
<button class="nk-btn nk-btn-primary tall">Start chat</button><div style="height:8px"></div></main><div class="home"></div>`));

// 07 Board
const bcard = (t, d, br, ch, age, m) => `<article class="card cg-glass"><h3>${t}</h3><p>${d}</p><div class="top"><span class="dot ${ch}"></span>${md(m)}<span style="flex:1"></span><span class="meta" style="display:flex;gap:6px;align-items:center">${ic('branch', 14)}${br}</span></div><div class="meta">${age}</div></article>`;
pages.push(tabPage('07-board', 'Board', 'board', `
<div style="display:flex;gap:var(--space-2)"><button class="pill" style="height:var(--p-tap);padding:0 14px;font-size:var(--p-body)">canopy ${ic('down', 16)}</button><span style="flex:1"></span><button class="pill" style="height:var(--p-tap);padding:0 14px;font-size:var(--p-body)">Mine</button></div>
${seg(['To do 4', 'Doing 3', 'Waiting 2', 'Done 5'], 1)}
${bcard('Board toolbar alignment', 'Match Settings: one control height, one icon box.', 'board-next', 'w', 'Updated 12m ago', 'Sonnet')}
${bcard('Archive panel filters', 'Date range and project filter for archived cards.', 'feat/archive-filters', 'w', 'Updated 1h ago', 'Codex')}
${bcard('Phone layout variants', 'Tabs and sheet drafts for the iPhone.', 'feat/phone-access', 'w', 'Updated 2m ago', 'Opus')}
<button class="nk-btn nk-btn-default tall">${ic('plus', 16)} Add card</button>`));

// 08 Inbox
pages.push(tabPage('08-inbox', 'Inbox', 'inbox', `
${seg(['All 5', 'GitHub 3', 'Linear 2'], 0)}
<div class="list pv-card">
${row({ icon: 'branch', t: 'fix(inbox): keep unread badges on upgrade', s: 'joshuahillard/canopy, PR #51, checks passing', end: '<span class="badge">1</span>' })}
${row({ icon: 'branch', t: 'Review requested: agent-rules hooks', s: 'joshuahillard/agent-rules, PR #14', end: '<span class="badge">1</span>' })}
${row({ icon: 'alert', t: 'CI failed on feat/phone-access', s: 'joshuahillard/canopy, run 4812', end: '40m' })}
${row({ icon: 'inbox', t: 'CAN-212 Phone access over Tailscale', s: 'Linear, In progress, assigned to you', end: '<span class="badge">1</span>' })}
${row({ icon: 'inbox', t: 'CAN-219 Face ID lock on resume', s: 'Linear, Todo, mentioned you', end: '<span class="badge">1</span>' })}
</div>
<div class="btns"><button class="nk-btn nk-btn-default">Mark all read</button><button class="nk-btn nk-btn-default">Open in chat</button></div>`));

// 09 Automations
pages.push(page('09-automations', 'Automations', `${hdr('Automations', { back: true })}<main class="body">
<div class="sec">Automations</div>
<div class="list pv-card">
<div class="row"><div class="tx"><b>Morning brief</b><span>Weekdays 7:30, Sonnet, Library Nook</span></div><span class="tog on"></span></div>
<div class="row"><div class="tx"><b>Nightly rules sync</b><span>Every 15 min, agent-rules</span></div><span class="tog on"></span></div>
<div class="row"><div class="tx"><b>Release notes draft</b><span>On tag, Opus, canopy</span></div><span class="tog"></span></div></div>
<div class="sec">Breeze</div>
<div class="list pv-card">${row({ icon: 'bolt', t: 'Triage new GitHub issues', s: 'Last run 20m ago, 3 handled', end: '' })}${row({ icon: 'bolt', t: 'Watch CI on open PRs', s: 'Running now, MAIN-PC', end: '<span class="dot w"></span>' })}${row({ icon: 'bolt', t: 'Tidy Library Nook inbox', s: 'Paused', end: '' })}</div>
<button class="nk-btn nk-btn-default tall">${ic('plus', 16)} New automation</button></main><div class="home"></div>`));

// 10 Agent tree
const node = (m, t, s, d) => `<div class="node cg-glass-sm"><span class="dot ${d}"></span><div class="tx" style="flex:1;min-width:0;display:flex;flex-direction:column"><b style="font-weight:var(--fw-medium)">${t}</b><span class="meta">${s}</span></div>${md(m)}</div>`;
pages.push(page('10-agent-tree', 'Agent tree', `${hdr('Agent tree', { back: true, sub: 'MAIN-PC, Phone layout variants' })}<main class="body">
${node('Opus', 'Phone layout variants', 'Lead, 62% context', 'w')}
<div class="kids" style="display:flex;flex-direction:column;gap:var(--space-2)">
${node('Sonnet', 'Variant A drafter', 'Writing 06-new-chat.html', 'w')}
${node('Sonnet', 'Variant B drafter', 'Rendering screenshots', 'w')}
${node('Grok', 'Mock data check', 'Done, 4 min ago', 'd')}
<div class="kids" style="margin-left:22px;display:flex;flex-direction:column;gap:var(--space-2)">${node('Codex', 'Token lint', 'Idle', 'i')}</div></div>
<div class="btns" style="margin-top:auto"><button class="nk-btn nk-btn-default">Stop all workers</button></div><div style="height:8px"></div></main><div class="home"></div>`));

// 11 Search
pages.push(page('11-search', 'Search', `${status.replace(status, '').length ? '' : ''}<div style="height:0"></div><main class="body" style="padding-top:var(--space-2)">
<div style="display:flex;gap:var(--space-2);align-items:center"><label class="field on" style="flex:1">${ic('search', 18)}<span>tailscale<span style="color:var(--accent-text)">|</span></span></label><button class="nk-btn nk-btn-default" style="margin:0;height:var(--p-tap);padding:0 14px;font-size:var(--p-body)">Cancel</button></div>
${seg(['All', 'Chats', 'Files', 'Cards'], 0)}
<div class="sec">Chats</div>
<div class="list pv-card">${row({ dot: 'w', t: 'Phone access over Tailscale', s: 'canopy, Opus, 3 matches' })}${row({ dot: 'd', t: 'Tailscale serve notes', s: 'two-pc, Codex, 1 match' })}</div>
<div class="sec">Files</div>
<div class="list pv-card">${row({ icon: 'file', t: 'server/remote.mjs', s: 'canopy, line 41' })}${row({ icon: 'file', t: 'Remote Access.md', s: 'Library Nook, Systems' })}</div></main><div class="kbd">Keyboard area</div>`));

// 12 Terminal
pages.push(page('12-terminal', 'Terminal', `${hdr('Terminal', { back: true, sub: 'MAIN-PC, canopy', right: `<span class="pill">${ic('term', 14)} bash</span>` })}<main class="body">
<div class="term cg-glass mono"><span class="m">joshb@MAIN-PC canopy $</span> npm test<br><span class="m">&gt; canopy@0.3.13 test</span><br><span class="g">ok</span> server/remote.test.mjs<br><span class="g">ok</span> server/auth.test.mjs<br><span class="g">ok</span> server/platform.test.mjs<br><span class="y">skip</span> e2e/phone.spec.mjs<br><br><span class="m">tests 214, pass 213, skipped 1</span><br><span class="m">joshb@MAIN-PC canopy $</span> git status -sb<br>## feat/phone-access<br><span class="m">joshb@MAIN-PC canopy $</span> <span style="color:var(--accent-text)">|</span></div>
<div class="keys">${['Esc', 'Tab', 'Ctrl', 'Up', 'Down', 'Paste'].map((k) => `<button>${k}</button>`).join('')}</div>
<div style="height:4px"></div></main><div class="kbd">Keyboard area</div>`));

// 13 Home stats
const bars = [40, 62, 35, 80, 55, 92, 70].map((h) => `<i style="height:${h}%"></i>`).join('');
pages.push(page('13-home-stats', 'Home stats', `${hdr('Home stats', { back: true })}<main class="body">
${seg(['Today', '7 days', '30 days'], 1)}
<div class="grid2"><div class="tile cg-glass"><b>4.2M</b><span>Tokens this week</span></div><div class="tile cg-glass"><b>38</b><span>Commits</span></div><div class="tile cg-glass"><b>27</b><span>Chats started</span></div><div class="tile cg-glass"><b>6</b><span>PRs merged</span></div></div>
<div class="card cg-glass"><h3>Tokens per day</h3><div class="bars">${bars}</div><div class="days"><span>Mon</span><span>Tue</span><span>Wed</span><span>Thu</span><span>Fri</span><span>Sat</span><span>Sun</span></div></div>
<div class="list pv-card">${row({ icon: 'chat', t: 'Opus', s: '2.1M tokens, 14 chats', end: '' })}${row({ icon: 'chat', t: 'Sonnet', s: '1.4M tokens, 9 chats', end: '' })}${row({ icon: 'chat', t: 'Codex and Grok', s: '0.7M tokens, 4 chats', end: '' })}</div></main><div class="home"></div>`));

// 14 More and settings
pages.push(tabPage('14-more-settings', 'More', 'more', `
<div class="list pv-card">${[['bolt', 'Automations', 'Breeze, 3 running'], ['tree', 'Agent tree', 'Workers of the open chat'], ['search', 'Search', 'Chats, files, cards'], ['term', 'Terminal', 'MAIN-PC'], ['home', 'Home stats', 'Tokens and commits'], ['archive', 'Archive', '41 chats'], ['heart', 'Health', 'All checks passing'], ['refresh', 'Updates', 'Up to date, 0.3.13']].map(([i, t, s]) => row({ icon: i, t, s })).join('')}</div>
<div class="sec">This phone</div>
<div class="list pv-card">${row({ icon: 'gear', t: 'Settings', s: 'Appearance, glass, notifications' })}${row({ icon: 'home', t: 'PC', s: '', end: 'MAIN-PC', chev: false })}${row({ icon: 'lock', t: 'Lock now', s: 'Face ID needed to reopen' })}${row({ icon: 'out', t: 'Sign out', s: 'Removes this phone from MAIN-PC', danger: true })}</div>`));

// 15 Archive and health
pages.push(page('15-archive-health', 'Archive and Health', `${hdr('Archive', { back: true })}<main class="body">
${seg(['Archive', 'Health'], 0)}
<div class="list pv-card">${row({ dot: 'd', t: 'Release notes for 0.3.12', s: 'canopy, Sonnet, archived 2d ago', end: '' })}${row({ dot: 'd', t: 'Kuromi logo redraw', s: 'canopy, Opus, archived 3d ago', end: '' })}${row({ dot: 'd', t: 'Move notes to hubs', s: 'Library Nook, Grok, archived 5d ago', end: '' })}</div>
<div class="sec">Health</div>
<div class="card cg-glass">${[['Server on MAIN-PC', 'Running, 3 days', 'd'], ['Tailscale link', 'Connected, 24 ms', 'd'], ['Agent CLIs', 'Claude, Codex, Cursor, Grok found', 'd'], ['Disk', '41 GB free on C:', 'q']].map(([a, b, d]) => `<div class="top" style="min-height:44px"><span class="dot ${d}"></span><div style="flex:1"><b style="font-weight:var(--fw-medium)">${a}</b><div class="meta">${b}</div></div></div>`).join('')}</div></main><div class="home"></div>`));

for (const p of pages) writeFileSync(join(here, `${p.file}.html`), p.html);
console.log(pages.length, 'pages');
