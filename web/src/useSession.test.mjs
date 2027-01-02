import { register } from 'node:module';
import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

// The sources import each other without extensions; react is swapped for a one-component hook runner so useSession runs in node.
const reactStub = `const h = () => globalThis.__hooks;
export const useRef = (v) => h().useRef(v);
export const useState = (v) => h().useState(v);
export const useMemo = (f, d) => h().useMemo(f, d);
export const useCallback = (f, d) => h().useMemo(() => f, d);
export const useEffect = (f, d) => h().useEffect(f, d);
export const useSyncExternalStore = (s, get) => get();`;
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(s, c, next) {
  if (s === 'react') return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(reactStub)}), shortCircuit: true };
  try { return await next(s, c); } catch (e) {
    if (!s.startsWith('.')) throw e;
    for (const x of ['.ts', '.tsx']) { try { return await next(s + x, c); } catch {} }
    throw e;
  }
}`));

globalThis.location = { search: '', hostname: 'localhost', protocol: 'http:', host: 'localhost', pathname: '/' };
const storage = new Map();
Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => { storage.set(k, String(v)); },
  removeItem: (k) => { storage.delete(k); },
} });

// Network fakes: each POST waits until the test settles it; sockets are driven by hand.
let posts = [];
globalThis.fetch = (url, init) => new Promise((resolve, reject) => {
  posts.push({ url: String(url), body: init?.body ? JSON.parse(init.body) : undefined,
    ok: () => resolve({ ok: true, status: 200, statusText: 'OK', text: async () => '{}' }),
    fail: (msg = 'boom', status = 500) => resolve({ ok: false, status, statusText: 'Error', text: async () => msg }),
    reject });
});
let sockets = [];
globalThis.WebSocket = class { constructor(url) { this.url = url; sockets.push(this); } close() {} };

// A single mounted component: hooks keep their slots across renders, effects run after a render when their deps change.
function mount(hook) {
  const slots = [];
  let i = 0;
  let pending = [];
  const changed = (a, b) => !a || !b || a.length !== b.length || a.some((x, k) => !Object.is(x, b[k]));
  globalThis.__hooks = {
    useRef: (v) => { const k = i++; if (!(k in slots)) slots[k] = { current: v }; return slots[k]; },
    useState: (v) => {
      const k = i++;
      if (!(k in slots)) { const s = [typeof v === 'function' ? v() : v, (n) => { s[0] = typeof n === 'function' ? n(s[0]) : n; }]; slots[k] = s; }
      return [slots[k][0], slots[k][1]];
    },
    useMemo: (f, d) => { const k = i++; if (!(k in slots) || changed(slots[k].d, d)) slots[k] = { v: f(), d }; return slots[k].v; },
    useEffect: (f, d) => { const k = i++; const prev = slots[k]; if (!prev || changed(prev.d, d)) { slots[k] = { d, cleanup: prev?.cleanup }; pending.push(k); slots[k].run = f; } },
  };
  const render = () => {
    i = 0;
    pending = [];
    const out = hook();
    for (const k of pending) { slots[k].cleanup?.(); slots[k].cleanup = slots[k].run() ?? undefined; }
    return out;
  };
  return render;
}

import { q } from './sessionQueue.ts';
const { useSession, useSessionHistory, dropQueue } = await import('./useSession.ts');
const tick = () => new Promise((r) => setTimeout(r, 0));

function open(id = 's1') {
  const render = mount(() => useSession(id));
  render();
  const ws = sockets[sockets.length - 1];
  const frame = (f) => { ws.onmessage({ data: JSON.stringify(f) }); return render(); };
  ws.onopen();
  return { render, ws, frame, event: (event) => frame({ type: 'event', event }) };
}
const sends = () => posts.filter((p) => p.url.endsWith('/send'));
let seq = 0;
const ev = (e) => ({ seq: ++seq, ts: new Date(seq * 1000).toISOString(), ...e });

// A send left waiting by an earlier test would hold the next test's chat, so each test starts with every send answered.
beforeEach(async () => {
  for (const p of posts) p.fail();
  await tick();
  posts = []; sockets = []; storage.clear(); seq = 0;
});

test('a failed send leaves no sent bubble, keeps the text queued and a retry shows it once', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [] });
  s.render().send('hello');
  assert.equal(s.render().items.filter((i) => i.kind === 'user').length, 1);
  sends()[0].fail('offline');
  await tick();
  let h = s.render();
  assert.equal(h.items.filter((i) => i.kind === 'user').length, 0);
  assert.deepEqual(h.queue, [q('hello')]);
  assert.match(h.error, /offline/);
  assert.equal(h.busy, false);
  h.send('again');
  assert.deepEqual(sends().slice(1).map((p) => p.body.text), ['hello']);
  sends()[1].ok();
  await tick();
  h = s.event(ev({ type: 'user', text: 'hello' }));
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['hello']);
  assert.deepEqual(h.queue, [q('again')]);
});

test('Stop keeps the queued messages when the stop request fails', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('later');
  assert.deepEqual(s.render().queue, [q('later')]);
  const stopping = s.render().stop();
  posts.find((p) => p.url.endsWith('/stop')).fail('no');
  await stopping;
  assert.deepEqual(s.render().queue, [q('later')]);
});

test('Stop clears the queue when it succeeds, even if the end event arrives first', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('later');
  const stopping = s.render().stop();
  s.event(ev({ type: 'end', code: 0 }));
  posts.find((p) => p.url.endsWith('/stop')).ok();
  await stopping;
  assert.deepEqual(s.render().queue, []);
  assert.equal(sends().length, 0);
});

test('queued messages go out after a turn ends in an error or the agent exits, oldest first', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('one');
  s.render().send('two');
  s.event(ev({ type: 'error', message: 'bad' }));
  assert.deepEqual(sends().map((p) => p.body.text), ['one']);
  sends()[0].ok();
  await tick();
  s.event(ev({ type: 'status', status: 'running', busy: true }));
  s.event(ev({ type: 'end', code: 1 }));
  assert.deepEqual(sends().map((p) => p.body.text), ['one', 'two']);
});

test('a new message typed while older ones wait in the queue goes after them', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('first');
  s.event(ev({ type: 'status', status: 'error', busy: false }));
  s.render().send('second');
  assert.deepEqual(sends().map((p) => p.body.text), ['first']);
});

test('an idle status from the finished turn does not clear busy while the next send is in flight', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('next');
  s.event(ev({ type: 'result', isError: false }));
  assert.equal(sends().length, 1);
  const h = s.event(ev({ type: 'status', status: 'idle', busy: false }));
  assert.equal(h.busy, true);
  h.send('third');
  assert.equal(sends().length, 1);
  assert.deepEqual(s.render().queue, [q('third')]);
});

test('server echoes match the oldest optimistic message, so close sends never show twice', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [] });
  s.render().send('B');
  sends()[0].ok();
  await tick();
  s.event(ev({ type: 'status', status: 'idle', busy: false }));
  s.render().send('C');
  s.event(ev({ type: 'user', text: 'B' }));
  const h = s.event(ev({ type: 'user', text: 'C' }));
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['B', 'C']);
});

test('queued messages survive leaving the chat and are sent when it is free again', async () => {
  const a = open('s1');
  a.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  a.render().send('keep me');
  const b = open('s1');
  assert.deepEqual(b.render().queue, [q('keep me')]);
  b.frame({ type: 'replay', events: [ev({ type: 'result', isError: false })] });
  assert.deepEqual(sends().map((p) => p.body.text), ['keep me']);
  assert.deepEqual(b.render().queue, []);
});

test("a worker's text and tool calls stay out of the main conversation", () => {
  const s = open();
  const h = s.frame({ type: 'replay', events: [
    ev({ type: 'assistant_text', text: 'main says', parentToolUseId: null }),
    ev({ type: 'tool_use', id: 'w1', name: 'Bash', input: {}, parentToolUseId: 'task-1' }),
    ev({ type: 'assistant_text', text: 'worker says', parentToolUseId: 'task-1' }),
  ] });
  assert.deepEqual(h.items.map((i) => i.kind === 'assistant' ? i.text : i.kind), ['main says']);
});

test('a message steered in mid-reply sits below that reply instead of splitting it in two', () => {
  const s = open();
  const h = s.frame({ type: 'replay', events: [
    ev({ type: 'message_start', messageId: 'm1' }),
    ev({ type: 'text_delta', text: 'one ', messageId: 'm1' }),
    ev({ type: 'user', text: 'steer' }),
    ev({ type: 'text_delta', text: 'two', messageId: 'm1' }),
    ev({ type: 'assistant_text', text: 'one two', messageId: 'm1' }),
    ev({ type: 'message_start', messageId: 'm2' }),
    ev({ type: 'assistant_text', text: 'STEERED', messageId: 'm2' }),
  ] });
  assert.deepEqual(h.items.map((i) => i.text ?? i.kind), ['one two', 'steer', 'STEERED']);
});

test('a reply cut off below a steered message ends there and the next reply starts its own bubble', () => {
  const s = open();
  const h = s.frame({ type: 'replay', events: [
    ev({ type: 'message_start', messageId: 'm1' }),
    ev({ type: 'text_delta', text: 'one', messageId: 'm1' }),
    ev({ type: 'user', text: 'steer' }),
    ev({ type: 'message_start', messageId: 'm2' }),
    ev({ type: 'text_delta', text: 'STEERED', messageId: 'm2' }),
  ] });
  assert.deepEqual(h.items.map((i) => i.text ?? i.kind), ['one', 'steer', 'STEERED']);
  assert.equal(h.items[0].streaming, false);
});

test('a replay frame that carries busy keeps Stop showing after a long turn', () => {
  const s = open();
  const h = s.frame({ type: 'replay', busy: true, events: [ev({ type: 'assistant_text', text: 'partway' })] });
  assert.equal(h.busy, true);
});

test('a reconnect that skips a range of events offers Load earlier', () => {
  const s = open();
  let h = s.frame({ type: 'replay', events: [ev({ type: 'user', text: 'a' }), ev({ type: 'assistant_text', text: 'b' })] });
  assert.equal(h.hasEarlier, false);
  seq = 50;
  h = s.frame({ type: 'replay', events: [ev({ type: 'assistant_text', text: 'later' })] });
  assert.equal(h.hasEarlier, true);
});

test('a send the server echoed is not sent again when its reply is lost', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [] });
  s.render().send('deploy');
  s.event(ev({ type: 'user', text: 'deploy' }));
  sends()[0].fail('reply lost');
  await tick();
  let h = s.render();
  assert.deepEqual(h.queue, []);
  assert.equal(h.error, null);
  h = s.event(ev({ type: 'result', isError: false }));
  assert.equal(sends().length, 1);
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['deploy']);
});

// One mounted chat view whose chat can change, so leaving the chat runs the effect cleanup.
function openSwitchable(id) {
  let current = id;
  const render = mount(() => useSession(current));
  render();
  return { render, go: (next) => { current = next; return render(); } };
}

test('a send that fails after leaving the chat is back in the queue when the chat opens again', async () => {
  const a = openSwitchable('s1');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [] }) });
  a.render().send('keep me');
  a.go(null);
  sends()[0].fail('offline');
  await tick();
  const b = open('s1');
  assert.deepEqual(b.render().queue, [q('keep me')]);
});

test('a chat opened again while its earlier send is waiting sends nothing until that send is answered', async () => {
  const a = openSwitchable('s1');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [] }) });
  a.render().send('first');
  a.go(null);
  const b = open('s1');
  b.frame({ type: 'replay', events: [] });
  b.render().send('second');
  assert.deepEqual(sends().map((p) => p.body.text), ['first']);
  sends()[0].fail('offline');
  await tick();
  assert.deepEqual(b.render().queue, [q('first'), q('second')]);
  assert.equal(sends().length, 1);
});

test('a reconnect before the server answers keeps the sent bubble and does not post the next message alongside it', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [] });
  s.render().send('one');
  s.render().send('two');
  const h = s.frame({ type: 'replay', busy: false, events: [] });
  assert.deepEqual(sends().map((p) => p.body.text), ['one']);
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['one']);
  assert.equal(h.busy, true);
  assert.deepEqual(h.queue, [q('two')]);
});

test('an echo in the reconnect replay confirms the send, and an older message with the same text does not', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [ev({ type: 'user', text: 'yes' }), ev({ type: 'result', isError: false })] });
  s.render().send('yes');
  let h = s.frame({ type: 'replay', events: [] });
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['yes', 'yes']);
  h = s.frame({ type: 'replay', events: [ev({ type: 'user', text: 'yes' })] });
  assert.deepEqual(h.items.filter((i) => i.kind === 'user').map((i) => i.text), ['yes', 'yes']);
  sends()[0].fail('reply lost');
  await tick();
  assert.deepEqual(s.render().queue, []);
});

test('a send the server refuses with a 4xx is dropped with an error and the next queued message goes out', async () => {
  for (const status of [400, 404, 409]) {
    for (const p of posts) p.fail();
    await tick();
    posts = []; sockets = []; storage.clear();
    const s = open(`r${status}`);
    s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
    s.render().send('bad');
    s.render().send('good');
    s.event(ev({ type: 'status', status: 'idle', busy: false }));
    assert.deepEqual(sends().map((p) => p.body.text), ['bad']);
    sends()[0].fail('no such chat', status);
    await tick();
    const h = s.render();
    assert.match(h.error, /no such chat/);
    assert.deepEqual(sends().map((p) => p.body.text), ['bad', 'good']);
    assert.ok(!h.queue.some((x) => x.text === 'bad'));
    assert.equal(h.items.filter((i) => i.kind === 'user' && i.text === 'bad').length, 0);
  }
});

test('a send that fails with a 5xx stays at the head of the queue', async () => {
  const s = open();
  s.frame({ type: 'replay', events: [] });
  s.render().send('later');
  sends()[0].fail('busy', 503);
  await tick();
  assert.deepEqual(s.render().queue, [q('later')]);
});

test('a deleted chat loses its saved queue', async () => {
  const s = open('gone');
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('never');
  assert.match(storage.get('canopy.queues'), /never/);
  dropQueue('gone');
  assert.doesNotMatch(storage.get('canopy.queues'), /never/);
});

test('an ended or failed status during a send still applies; a plain idle does not', async () => {
  for (const status of ['ended', 'error']) {
    const s = open(`st-${status}`);
    s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
    s.render().send('next');
    s.event(ev({ type: 'status', status: 'idle', busy: false }));
    assert.equal(s.render().busy, true);
    const h = s.event(ev({ type: 'status', status, busy: false }));
    assert.equal(h.busy, false);
    assert.equal(h.ended, status === 'ended');
  }
});

test('steer while busy posts steer:true at once; context percent rounds and caps', async () => {
  const s = open('steer1');
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().steer('now');
  assert.equal(posts[posts.length - 1].body.steer, true);
  const { contextPercent, contextWindowOf } = await import('./models.ts');
  assert.equal(contextPercent(84000, 200000), 42);
  assert.equal(contextPercent(300000, 200000), 100);
  for (const m of ['gemini-4-neon-high', 'gemini-4-carbon-medium', 'gemini-helium-low']) assert.equal(contextWindowOf(m), 512000, m);
  assert.equal(contextWindowOf('opus'), 200000);
  assert.equal(contextWindowOf('claude-opus-5-6[1m]'), 1000000);
});

test('a steer the server refuses goes back to the front of the queue', async () => {
  const s = open('steer2');
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().steer('now');
  sends()[sends().length - 1].fail('offline');
  await tick();
  const h = s.render();
  assert.deepEqual(h.queue, [q('now')]);
  assert.match(h.error, /queued instead/);
  assert.equal(h.items.some((i) => i.text === 'now'), false);
});

test('a steer that fails after Stop is dropped, not queued to start a new turn', async () => {
  const s = open('steer3');
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().steer('later');
  void s.render().stop();
  sends()[sends().length - 1].fail('offline');
  await tick();
  const h = s.render();
  assert.deepEqual(h.queue, []);
  assert.match(h.error, /Not sent/);
});

test('Stop that fails after leaving the chat puts the queue back', async () => {
  const a = openSwitchable('s1');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] }) });
  a.render().send('keep me');
  const stopping = a.render().stop();
  a.go(null);
  posts.find((p) => p.url.endsWith('/stop')).fail('no');
  await stopping;
  assert.deepEqual(JSON.parse(storage.get('canopy.queues')).s1, [q('keep me')]);
  assert.deepEqual(open('s1').render().queue, [q('keep me')]);
});

test('Stop failing after a post failed restores the in-flight message ahead of the kept queue', async () => {
  const a = openSwitchable('s1');
  a.render().send('A');
  a.render().send('B');
  const stopping = a.render().stop();
  a.go(null);
  sends()[sends().length - 1].fail('down');
  await tick();
  posts.find((p) => p.url.endsWith('/stop')).fail('no');
  await stopping;
  assert.deepEqual(JSON.parse(storage.get('canopy.queues')).s1, [q('A'), q('B')]);
});

test('useSessionHistory keeps loaded events when live changes', async () => {
  const realSet = globalThis.setTimeout, realClear = globalThis.clearTimeout, realFetch = globalThis.fetch;
  globalThis.document = { hidden: false, addEventListener() {}, removeEventListener() {} };
  globalThis.setTimeout = (f, ms, ...a) => (ms === 10_000 ? { fake: true } : realSet(f, ms, ...a));
  globalThis.clearTimeout = (h) => { if (!h?.fake) realClear(h); };
  const urls = [];
  const e1 = { host: 'h', session_id: 'x1', event: 'UserPromptSubmit', prompt: 'hi', ts: '2026-01-01T00:00:00.000Z' };
  globalThis.fetch = async (url) => { urls.push(String(url)); return { ok: true, headers: { get: () => '0' }, json: async () => (urls.length === 1 ? [e1] : []) }; };
  try {
    const session = { key: 'h:x1', host: 'h', session_id: 'x1' };
    let live = false;
    const render = mount(() => useSessionHistory(session, live));
    render();
    await tick();
    assert.equal(render().events.length, 1);
    live = true;
    render();
    await tick();
    assert.equal(urls.length, 2, 'polling resumes when live turns true');
    assert.match(urls[1], /since=2026-01-01T00%3A00%3A00.000Z/);
    live = false;
    const h = render();
    await tick();
    assert.equal(h.events.length, 1);
    assert.equal(h.loading, false);
    assert.equal(urls.length, 2);
    live = true;
    render();
    await tick();
    assert.equal(urls.length, 3);
    assert.equal(render().events.length, 1);
  } finally {
    globalThis.setTimeout = realSet; globalThis.clearTimeout = realClear; globalThis.fetch = realFetch; delete globalThis.document;
  }
});

test('Stop that fails after leaving and re-entering the chat shows the queue again', async () => {
  const a = openSwitchable('s1');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] }) });
  a.render().send('keep me');
  const stopping = a.render().stop();
  a.go('s2');
  const back = a.go('s1');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] }) });
  assert.deepEqual(back.queue, []);
  posts.find((p) => p.url.endsWith('/stop')).fail('no');
  await stopping;
  await tick();
  assert.deepEqual(a.render().queue, [q('keep me')]);
  assert.deepEqual(JSON.parse(storage.get('canopy.queues')).s1, [q('keep me')]);
});

test('with storage full, a transient send failure keeps the other queued messages', async () => {
  const realSet = localStorage.setItem;
  localStorage.setItem = () => { throw new Error('QuotaExceededError'); };
  try {
    const s = open();
    s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
    s.render().send('A');
    s.render().send('B');
    s.event(ev({ type: 'end', code: 0 }));
    assert.deepEqual(sends().map((p) => p.body.text), ['A']);
    sends()[0].fail('offline');
    await tick();
    assert.deepEqual(s.render().queue, [q('A'), q('B')]);
  } finally { localStorage.setItem = realSet; }
});

test('a steer that fails after leaving the chat is back in the saved queue', async () => {
  const a = openSwitchable('steer4');
  sockets.at(-1).onmessage({ data: JSON.stringify({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] }) });
  a.render().steer('keep me');
  a.go(null);
  sends().at(-1).fail('offline');
  await tick();
  assert.deepEqual(open('steer4').render().queue, [q('keep me')]);
});

const busyReplay = { type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] };

test('a steer that fails after the chat opened again joins that queue and a later send keeps it', async () => {
  const a = openSwitchable('steer6');
  sockets.at(-1).onmessage({ data: JSON.stringify(busyReplay) });
  a.render().steer('keep me');
  const steered = sends().at(-1);
  a.go(null);
  const b = open('steer6');
  b.frame(busyReplay);
  steered.fail('offline');
  await tick();
  b.render().send('next');
  assert.deepEqual(b.render().queue, [q('keep me'), q('next')]);
});

test('a steer that fails after Stop in the chat opened again is dropped', async () => {
  const a = openSwitchable('steer7');
  sockets.at(-1).onmessage({ data: JSON.stringify(busyReplay) });
  a.render().steer('drop me');
  const steered = sends().at(-1);
  a.go(null);
  const b = open('steer7');
  b.frame(busyReplay);
  void b.render().stop();
  steered.fail('offline');
  await tick();
  assert.deepEqual(b.render().queue, []);
  assert.ok(!(JSON.parse(storage.get('canopy.queues') ?? '{}').steer7 ?? []).includes('drop me'));
});

test('Steer now takes a queued message out once, even when clicked again', () => {
  const s = open('steer5');
  s.frame({ type: 'replay', events: [ev({ type: 'status', status: 'running', busy: true })] });
  s.render().send('A');
  s.render().send('B');
  const h = s.render();
  assert.equal(h.unqueue(0, 'A'), true);
  assert.equal(h.unqueue(0, 'A'), false);
  assert.deepEqual(s.render().queue, [q('B')]);
});

test('a send that fails with a 5xx on an idle chat is tried once more on its own', async () => {
  const mine = () => sends().filter((p) => p.url.includes('/retry1/'));
  const s = open('retry1');
  s.frame({ type: 'replay', events: [] });
  s.render().send('again');
  mine()[0].fail('busy', 503);
  await tick();
  assert.equal(mine().length, 1);
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal(mine().length, 2);
  mine()[1].fail('busy', 503);
  await new Promise((r) => setTimeout(r, 2100));
  assert.equal(mine().length, 2);
});

test('a handoff event becomes a handoff item in order and leaves busy and the assistant items alone', () => {
  const s = open();
  s.frame({ type: 'replay', events: [
    ev({ type: 'user', text: 'hi' }),
    ev({ type: 'assistant_text', text: 'hello' }),
    ev({ type: 'result', isError: false }),
    ev({ type: 'status', status: 'idle', busy: false }),
    ev({ type: 'handoff', from: { model: 'claude-opus-5-5' }, to: { model: 'gpt-6.1-sol', account: 'a1' }, brief: 'brief' }),
  ] });
  const h = s.render();
  assert.deepEqual(h.items.map((i) => i.kind), ['user', 'assistant', 'result', 'handoff']);
  assert.equal(h.items[3].to.model, 'gpt-6.1-sol');
  assert.equal(h.items[3].brief, 'brief');
  assert.equal(h.busy, false);
  const after = s.event(ev({ type: 'handoff', from: { model: 'gpt-6.1-sol' }, to: { model: 'claude-opus-5-5' } }));
  assert.equal(after.items.filter((i) => i.kind === 'handoff').length, 2);
  assert.equal(after.busy, false);
  assert.equal(after.items.filter((i) => i.kind === 'assistant').length, 1);
});
