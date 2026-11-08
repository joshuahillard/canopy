// In-cluster end to end test. Node 24, no deps. Usage: node e2e.mjs main|session
const BASE = (process.env.CANOPY_URL || 'http://canopy.canopy-test.svc.cluster.local').replace(/\/$/, '');
let pass = 0;
let fail = 0;
const ok = (n) => { pass++; console.log(`PASS ${n}`); };
const bad = (n, d) => { fail++; console.log(`FAIL ${n}: ${d}`); };
const check = (n, cond, d = '') => (cond ? ok(n) : bad(n, d));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Per-user cookie jar keyed by host:port.
const jar = () => new Map();
const cookieFor = (j, u) => [...(j.get(new URL(u).host) || new Map())].map(([k, v]) => `${k}=${v}`).join('; ');
function store(j, u, res) {
  const host = new URL(u).host;
  const m = j.get(host) || new Map();
  for (const c of res.headers.getSetCookie()) {
    const [kv, ...attrs] = c.split(';');
    const i = kv.indexOf('=');
    const k = kv.slice(0, i).trim();
    const v = kv.slice(i + 1).trim();
    if (v === '' || attrs.some((a) => /^\s*max-age=0/i.test(a))) m.delete(k); else m.set(k, v);
  }
  j.set(host, m);
}
async function req(j, url, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  const ck = cookieFor(j, url);
  if (ck) headers.cookie = ck;
  const res = await fetch(url, { ...opts, headers, redirect: 'manual' });
  store(j, url, res);
  return res;
}
const unesc = (s) => s.replace(/&amp;/g, '&').replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

// Returns { status, cookie }; status is the canopy /auth/callback response status.
async function signIn(email) {
  const j = jar();
  let url = `${BASE}/auth/login`;
  let res;
  for (let hop = 0; hop < 15; hop++) {
    const u = new URL(url);
    const isCallback = u.pathname === '/auth/callback' && u.host === new URL(BASE).host;
    res = await req(j, url);
    if (isCallback) break;
    if (res.status >= 300 && res.status < 400) { url = new URL(res.headers.get('location'), url).href; continue; }
    const html = await res.text();
    const m = html.match(/<form[^>]*action="([^"]*)"/i);
    if (!m) throw new Error(`no login form at ${url} (status ${res.status})`);
    const action = new URL(unesc(m[1]), url).href;
    res = await req(j, action, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ login: email, password: 'password' }).toString(),
    });
    if (res.status < 300 || res.status >= 400) throw new Error(`login post gave ${res.status}`);
    url = new URL(res.headers.get('location'), action).href;
  }
  const cookie = j.get(new URL(BASE).host)?.get('canopy_session') || null;
  return { status: res.status, cookie };
}

async function api(cookie, path, { method = 'GET', body, headers = {} } = {}) {
  const h = { ...headers };
  if (cookie) h.cookie = `canopy_session=${cookie}`;
  if (body !== undefined) h['content-type'] = 'application/json';
  const res = await fetch(BASE + path, { method, headers: h, body: body === undefined ? undefined : JSON.stringify(body), redirect: 'manual' });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: res.status, json, text };
}

const startSession = (cookie) => api(cookie, '/api/sessions', { method: 'POST', body: { agent: 'claude', prompt: 'hello' } });

const eventsOf = (b) => (b?.events || b?.session?.events || [])
  .map((e) => ({ ...e, ...(e.data && typeof e.data === 'object' ? e.data : {}) }));

async function waitEvents(cookie, id) {
  const end = Date.now() + 60000;
  let evs = [];
  let tool = false;
  let text = false;
  while (Date.now() < end) {
    const r = await api(cookie, `/api/sessions/${id}`);
    evs = eventsOf(r.json);
    tool = evs.some((e) => e.kind === 'tool' && e.name === 'Bash');
    text = evs.some((e) => e.kind === 'text' && JSON.stringify(e).includes('creds:true'));
    if (tool && text) break;
    await sleep(1500);
  }
  return { tool, text, evs };
}

async function main() {
  const alice = await signIn('alice@example.test');
  const bob = await signIn('bob@example.test');
  const carol = await signIn('carol@example.test');

  let r = await api(alice.cookie, '/api/me');
  check('roles-alice-admin', r.json?.role === 'admin', `got ${r.status} ${r.text.slice(0, 120)}`);
  r = await api(bob.cookie, '/api/me');
  check('roles-bob-member', r.json?.role === 'member', `got ${r.status} ${r.text.slice(0, 120)}`);

  check('no-group-callback-403', carol.status === 403, `status ${carol.status}`);
  check('no-group-no-cookie', !carol.cookie, 'carol received canopy_session');
  r = await api(null, '/api/me');
  check('no-cookie-401', r.status === 401, `status ${r.status}`);

  r = await api(bob.cookie, '/api/me', { headers: { 'x-canopy-role': 'admin' } });
  check('client-role-ignored-me', r.json?.role === 'member', `role ${r.json?.role}`);
  r = await api(bob.cookie, '/api/audit');
  check('client-role-ignored-audit', r.status === 403, `status ${r.status}`);

  r = await api(bob.cookie, '/api/sessions', { method: 'POST', body: { agent: 'codex', prompt: 'hi' } });
  check('agent-disabled', r.status === 403 && r.json?.error === 'agent disabled by policy', `status ${r.status} ${r.text.slice(0, 120)}`);

  r = await startSession(bob.cookie);
  check('session-start-201', r.status === 201, `status ${r.status} ${r.text.slice(0, 160)}`);
  if (r.status === 201) {
    console.log(`INFO session=${r.json.id} pod=${r.json.podName}`);
    const w = await waitEvents(bob.cookie, r.json.id);
    check('session-tool-event', w.tool, `events: ${JSON.stringify(w.evs).slice(0, 300)}`);
    check('session-creds-text', w.text, 'no text event containing creds:true');
  }

  const want = [
    ['auth.sign_in', 'bob@example.test'], ['auth.sign_in_denied', 'carol@example.test'],
    ['session.start', null], ['session.prompt', null], ['session.tool', null], ['session.start_denied', null],
  ];
  let rows = [];
  for (let i = 0; i < 10; i++) {
    r = await api(alice.cookie, '/api/audit?limit=500');
    rows = Array.isArray(r.json) ? r.json : (r.json?.rows || r.json?.items || r.json?.audit || []);
    if (want.every(([a]) => rows.some((x) => x.action === a))) break;
    await sleep(2000);
  }
  const who = (x) => x.user || x.email;
  for (const [a, u] of want) {
    const hit = rows.find((x) => x.action === a && (!u || who(x) === u));
    if (!hit) { bad(`audit-${a}`, `no row (${rows.length} rows)`); continue; }
    const roleOk = a === 'auth.sign_in_denied' || (a === 'auth.sign_in' ? hit.role === 'member' : !!hit.role);
    check(`audit-${a}`, !!who(hit) && roleOk, `row ${JSON.stringify(hit).slice(0, 200)}`);
  }
}

async function session() {
  const bob = await signIn('bob@example.test');
  const r = await startSession(bob.cookie);
  if (r.status !== 201) { bad('session-start-201', `status ${r.status} ${r.text.slice(0, 160)}`); return; }
  console.log(`INFO session=${r.json.id} pod=${r.json.podName}`);
  ok('session-start-201');
}

try {
  if ((process.argv[2] || 'main') === 'session') await session(); else await main();
} catch (e) {
  bad('exception', e.stack || String(e));
}
console.log(`RESULT pass=${pass} fail=${fail}`);
process.exit(fail ? 1 : 0);
