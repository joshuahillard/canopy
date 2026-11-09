// The two pages a phone sees before it is signed in: /pair (after scanning the QR code) and /unlock (the phone's own lock).
// Self-contained so they load with no session; styled with Canopy's dark tokens and glass.

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
export const appName = (machine) => `Canopy ${String(machine).replace(/-PC$/i, "")}`;

export function phoneManifest(machine) {
  return JSON.stringify({
    name: appName(machine), short_name: appName(machine), start_url: "/unlock", scope: "/", display: "standalone",
    background_color: "#131714", theme_color: "#131714",
    icons: [{ src: "/phone-icon.png", sizes: "256x256", type: "image/png", purpose: "any" }],
  });
}

const CSS = `
html, body { margin: 0; min-height: 100%; }
body { min-height: 100dvh; display: grid; place-items: center; padding: max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom));
  font-size: var(--fs-phone-body); line-height: 1.55; color: var(--text); background: var(--bg); }
.card { width: min(420px, 100%); padding: 28px 24px; border-radius: var(--radius-m); }
.mark { display: flex; align-items: center; gap: 10px; font-size: var(--fs-body); color: var(--text-2); }
.mark img { width: 28px; height: 28px; border-radius: var(--radius-s); }
h1 { margin: 18px 0 6px; font-size: var(--fs-page); line-height: 1.25; font-weight: var(--fw-bold); }
p { margin: 0 0 14px; }
.muted { color: var(--text-2); font-size: var(--fs-phone-meta); }
.number { margin: 18px 0; font-size: var(--fs-display); line-height: 1; font-weight: var(--fw-bold); letter-spacing: 0.08em; text-align: center; font-variant-numeric: tabular-nums; }
.card .nk-btn { width: 100%; height: auto; min-height: 50px; margin-top: 8px; font-size: var(--fs-phone-button); }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-top: 1px solid var(--glass-edge); }
.row small { display: block; font-size: var(--fs-phone-small); color: var(--text-2); }
input[type=checkbox] { appearance: none; width: 51px; height: 31px; margin: 0; border-radius: 16px; background: var(--glass-fill-hover); position: relative; flex: none; transition: background .2s; }
input[type=checkbox]::after { content: ""; position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border-radius: 50%; background: var(--on-accent); transition: transform .2s; }
input[type=checkbox]:checked { background: var(--accent-fill); }
input[type=checkbox]:checked::after { transform: translateX(20px); }
.error { color: var(--stale); }
[hidden] { display: none !important; }
`;

const HELPERS = `
var b64 = function (buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, ''); };
var bytes = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
var post = function (url, body) { return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); }); };
var show = function (id) { document.querySelectorAll('[data-step]').forEach(function (el) { el.hidden = el.id !== id; }); };
var oops = function (e) { document.getElementById('err-text').textContent = (e && e.name === 'NotAllowedError') ? 'Unlock was cancelled.' : (e && e.message) || String(e); show('err'); };
`;

const PAIR_JS = `
var code = location.hash.slice(1), ticket = '';
history.replaceState(null, '', '/pair');
var poll = function () {
  fetch('/phone/status?ticket=' + encodeURIComponent(ticket)).then(function (r) { return r.json(); }).then(function (s) {
    if (s.state === 'approved') { window.__challenge = s.challenge; show('faceid'); }
    else if (s.state === 'claimed') setTimeout(poll, 1500);
    else oops(new Error('The PC denied this phone, or the code expired. Make a new code on the PC.'));
  }, function () { setTimeout(poll, 3000); });
};
if (!code) oops(new Error('Scan the QR code on the PC again.'));
else post('/phone/claim', { code: code }).then(function (r) { ticket = r.ticket; document.getElementById('number').textContent = r.number.slice(0, 3) + ' ' + r.number.slice(3); show('match'); poll(); }, oops);
document.getElementById('setup').addEventListener('click', function () {
  var btn = this; btn.disabled = true;
  navigator.credentials.create({ publicKey: {
    challenge: bytes(window.__challenge), rp: { id: location.hostname, name: 'Canopy' },
    user: { id: crypto.getRandomValues(new Uint8Array(16)), name: document.body.dataset.app, displayName: document.body.dataset.app },
    pubKeyCredParams: [{ type: 'public-key', alg: -7 }], attestation: 'none', timeout: 60000,
    authenticatorSelection: { authenticatorAttachment: 'platform', residentKey: 'preferred', userVerification: 'required' } } })
  .then(function (c) { return post('/phone/register', { ticket: ticket, remember: document.getElementById('remember').checked, name: /Android/.test(navigator.userAgent) ? 'Android phone' : 'iPhone',
      clientDataJSON: b64(c.response.clientDataJSON), attestationObject: b64(c.response.attestationObject) }); })
  .then(function () { sessionStorage.setItem('canopy.unlocked', '1'); show('done'); }, function (e) { btn.disabled = false; oops(e); });
});
document.getElementById('open').addEventListener('click', function () { location.replace('/'); });
document.getElementById('retry').addEventListener('click', function () { if (window.__challenge) show('faceid'); else document.getElementById('err-text').textContent = 'Scan the QR code on the PC again.'; });
`;

const UNLOCK_JS = `
var next = new URLSearchParams(location.search).get('next') || '/';
if (next.charAt(0) !== '/' || next.charAt(1) === '/' || next.indexOf('\\\\') !== -1) next = '/';
var btn = document.getElementById('unlock'), ready = null;
// The challenge is fetched ahead, so a tap goes straight to the phone's unlock: WebKit can drop the tap if a fetch runs first.
var fetchChallenge = function () {
  return post('/phone/challenge').then(function (c) {
    if (!c.allow.length) throw new Error('This phone is not paired with ' + document.body.dataset.pc + '. On the PC open Settings, Phone access, Add phone.');
    ready = c; setTimeout(function () { if (ready === c) ready = null; }, 90000);
    return c;
  });
};
var ask = function (c, tapped) {
  ready = null; btn.disabled = true;
  navigator.credentials.get({ publicKey: { challenge: bytes(c.challenge), rpId: location.hostname, userVerification: 'required', timeout: 60000,
    allowCredentials: c.allow.map(function (id) { return { type: 'public-key', id: bytes(id) }; }) } })
  .then(function (a) { return post('/phone/unlock', { id: a.id, clientDataJSON: b64(a.response.clientDataJSON), authenticatorData: b64(a.response.authenticatorData), signature: b64(a.response.signature) }); })
  .then(function () { sessionStorage.setItem('canopy.unlocked', '1'); location.replace(next); }, function (e) {
    btn.disabled = false; fetchChallenge().catch(function () {});
    // Unlock on open can be refused before any tap; the button is the way in then, so only a tapped attempt reports it.
    if (tapped || !e || e.name !== 'NotAllowedError') oops(e);
  });
};
btn.addEventListener('click', function () { if (ready) ask(ready, true); else fetchChallenge().then(function (c) { ask(c, true); }, oops); });
document.getElementById('retry').addEventListener('click', function () { show('lock'); });
fetchChallenge().then(function (c) { ask(c, false); }, oops);
`;

// An opaque status bar: with black-translucent, iOS 26 and later cut the Home Screen app short by the status bar height (WebKit bug 301994).
function page({ machine, title, body, script }) {
  const app = appName(machine);
  return `<!doctype html>
<html lang="en" data-theme="dark"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black">
<meta name="apple-mobile-web-app-title" content="${esc(app)}"><meta name="theme-color" content="#131714">
<link rel="manifest" href="/phone/manifest.webmanifest"><link rel="apple-touch-icon" href="/phone-icon.png">
<title>${esc(title)}</title><link rel="stylesheet" href="/app.css"><style>${CSS}</style></head>
<body data-app="${esc(app)}" data-pc="${esc(machine)}"><main class="card cg-glass">
<div class="mark"><img src="/phone-icon.png" alt="">${esc(app)}</div>
${body}
<section id="err" data-step hidden><h1>That didn't work</h1><p id="err-text" class="error"></p><button id="retry" type="button" class="nk-btn nk-btn-primary">Try again</button></section>
</main><script>${HELPERS}${script}</script></body></html>`;
}

export const pairPage = (machine) => page({ machine, title: `Pair with ${machine}`, script: PAIR_JS, body: `
<section id="wait" data-step><h1>Pairing with ${esc(machine)}</h1><p class="muted">Checking the code.</p></section>
<section id="match" data-step hidden><h1>Check the number</h1><p>${esc(machine)} shows a number too. Tap Approve on the PC only if it matches this one.</p>
<div class="number" id="number" aria-live="polite"></div><p class="muted">Waiting for the PC.</p></section>
<section id="faceid" data-step hidden><h1>Set up phone unlock</h1><p>Canopy will ask for your Face ID, Touch ID, fingerprint or passcode every time it opens on this phone.</p>
<label class="row" for="remember"><span>Remember this phone<small>Off: it signs out when Canopy closes, and pairing starts over.</small></span><input type="checkbox" id="remember" checked></label>
<button id="setup" type="button" class="nk-btn nk-btn-primary">Set up phone unlock</button></section>
<section id="done" data-step hidden><h1>Paired</h1><p>To open Canopy like an app, add it to your home screen. It will be called ${esc(appName(machine))}.</p>
<p class="muted">iPhone: tap Share, then Add to Home Screen. Android: tap the menu, then Add to Home screen or Install app.</p>
<button id="open" type="button" class="nk-btn nk-btn-primary">Open Canopy</button></section>` });

export const unlockPage = (machine) => page({ machine, title: `Unlock ${appName(machine)}`, script: UNLOCK_JS, body: `
<section id="lock" data-step><h1>${esc(machine)}</h1><p class="muted">Canopy on this PC is locked.</p>
<button id="unlock" type="button" class="nk-btn nk-btn-primary">Unlock</button></section>` });
