// The two pages a phone sees before it is signed in: /pair (after scanning the QR code) and /unlock (Face ID).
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
:root { color-scheme: dark; }
* { box-sizing: border-box; }
@font-face { font-family: "Plex"; src: url(/fonts/ibm-plex-sans.woff2) format("woff2"); font-weight: 100 700; }
html, body { margin: 0; min-height: 100%; }
body { min-height: 100dvh; display: grid; place-items: center; padding: max(24px, env(safe-area-inset-top)) 20px max(24px, env(safe-area-inset-bottom));
  font: 16px/1.55 "Plex", system-ui, sans-serif; color: #eaefeb; -webkit-font-smoothing: antialiased;
  background: radial-gradient(120% 70% at 20% 0%, rgba(61,122,90,0.38), transparent 60%), radial-gradient(90% 60% at 100% 100%, rgba(52,92,140,0.30), transparent 60%), #131714; }
.card { width: min(420px, 100%); padding: 28px 24px; border-radius: 20px; border: 1px solid rgba(255,255,255,0.08);
  background: rgba(255,255,255,0.055); box-shadow: inset 0 1px 0 rgba(255,255,255,0.08), 0 16px 40px rgba(0,0,0,0.35);
  -webkit-backdrop-filter: blur(24px) saturate(160%); backdrop-filter: blur(24px) saturate(160%); }
.mark { display: flex; align-items: center; gap: 10px; font-size: 13px; color: #b7c2bb; letter-spacing: 0.02em; }
.mark img { width: 28px; height: 28px; border-radius: 7px; }
h1 { margin: 18px 0 6px; font-size: 24px; line-height: 1.25; font-weight: 600; }
p { margin: 0 0 14px; color: #e0e6e2; }
.muted { color: #b7c2bb; font-size: 14px; }
.number { margin: 18px 0; font: 600 44px/1 "Plex", system-ui; letter-spacing: 0.08em; text-align: center; font-variant-numeric: tabular-nums; }
button { width: 100%; min-height: 50px; margin-top: 8px; border-radius: 12px; font: 600 17px "Plex", system-ui; color: #fff; cursor: pointer;
  border: 1px solid rgba(140,196,164,0.45); background: rgba(61,122,90,0.85); box-shadow: inset 0 1px 0 rgba(255,255,255,0.12); }
button:active { transform: translateY(1px); }
button[disabled] { opacity: 0.55; }
.row { display: flex; align-items: center; justify-content: space-between; gap: 16px; padding: 14px 0; border-top: 1px solid rgba(255,255,255,0.08); }
.row span { font-size: 15px; }
.row small { display: block; font-size: 13px; color: #b7c2bb; }
input[type=checkbox] { appearance: none; width: 51px; height: 31px; border-radius: 16px; background: rgba(255,255,255,0.16); position: relative; flex: none; transition: background .2s; }
input[type=checkbox]::after { content: ""; position: absolute; top: 2px; left: 2px; width: 27px; height: 27px; border-radius: 50%; background: #fff; transition: transform .2s; }
input[type=checkbox]:checked { background: #3d7a5a; }
input[type=checkbox]:checked::after { transform: translateX(20px); }
.error { color: #ffb4a8; }
[hidden] { display: none !important; }
`;

const HELPERS = `
var b64 = function (buf) { var s = '', a = new Uint8Array(buf); for (var i = 0; i < a.length; i++) s += String.fromCharCode(a[i]); return btoa(s).replace(/\\+/g, '-').replace(/\\//g, '_').replace(/=+$/, ''); };
var bytes = function (s) { s = s.replace(/-/g, '+').replace(/_/g, '/'); while (s.length % 4) s += '='; var b = atob(s), a = new Uint8Array(b.length); for (var i = 0; i < b.length; i++) a[i] = b.charCodeAt(i); return a; };
var post = function (url, body) { return fetch(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body || {}) }).then(function (r) { return r.json().catch(function () { return {}; }).then(function (j) { if (!r.ok) throw new Error(j.error || 'Something went wrong.'); return j; }); }); };
var show = function (id) { document.querySelectorAll('[data-step]').forEach(function (el) { el.hidden = el.id !== id; }); };
var oops = function (e) { document.getElementById('err-text').textContent = (e && e.name === 'NotAllowedError') ? 'Face ID was cancelled.' : (e && e.message) || String(e); show('err'); };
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
  .then(function (c) { return post('/phone/register', { ticket: ticket, remember: document.getElementById('remember').checked, name: 'iPhone',
      clientDataJSON: b64(c.response.clientDataJSON), attestationObject: b64(c.response.attestationObject) }); })
  .then(function () { sessionStorage.setItem('canopy.unlocked', '1'); show('done'); }, function (e) { btn.disabled = false; oops(e); });
});
document.getElementById('open').addEventListener('click', function () { location.replace('/'); });
document.getElementById('retry').addEventListener('click', function () { if (window.__challenge) show('faceid'); else document.getElementById('err-text').textContent = 'Scan the QR code on the PC again.'; });
`;

const UNLOCK_JS = `
var next = new URLSearchParams(location.search).get('next') || '/';
if (next.charAt(0) !== '/' || next.charAt(1) === '/') next = '/';
var go = function () {
  var btn = document.getElementById('unlock'); btn.disabled = true;
  post('/phone/challenge').then(function (c) {
    if (!c.allow.length) throw new Error('This phone is not paired with ' + document.body.dataset.pc + '. On the PC open Settings, Phone access, Add phone.');
    return navigator.credentials.get({ publicKey: { challenge: bytes(c.challenge), rpId: location.hostname, userVerification: 'required', timeout: 60000,
      allowCredentials: c.allow.map(function (id) { return { type: 'public-key', id: bytes(id) }; }) } });
  }).then(function (a) { return post('/phone/unlock', { id: a.id, clientDataJSON: b64(a.response.clientDataJSON), authenticatorData: b64(a.response.authenticatorData), signature: b64(a.response.signature) }); })
  .then(function () { sessionStorage.setItem('canopy.unlocked', '1'); location.replace(next); }, function (e) { btn.disabled = false; if (e && e.name === 'NotAllowedError') return; oops(e); });
};
document.getElementById('unlock').addEventListener('click', go);
document.getElementById('retry').addEventListener('click', function () { show('lock'); });
go();
`;

function page({ machine, title, body, script }) {
  const app = appName(machine);
  return `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="apple-mobile-web-app-capable" content="yes"><meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-status-bar-style" content="black-translucent">
<meta name="apple-mobile-web-app-title" content="${esc(app)}"><meta name="theme-color" content="#131714">
<link rel="manifest" href="/phone/manifest.webmanifest"><link rel="apple-touch-icon" href="/phone-icon.png">
<title>${esc(title)}</title><style>${CSS}</style></head>
<body data-app="${esc(app)}" data-pc="${esc(machine)}"><main class="card">
<div class="mark"><img src="/phone-icon.png" alt="">${esc(app)}</div>
${body}
<section id="err" data-step hidden><h1>That didn't work</h1><p id="err-text" class="error"></p><button id="retry" type="button">Try again</button></section>
</main><script>${HELPERS}${script}</script></body></html>`;
}

export const pairPage = (machine) => page({ machine, title: `Pair with ${machine}`, script: PAIR_JS, body: `
<section id="wait" data-step><h1>Pairing with ${esc(machine)}</h1><p class="muted">Checking the code.</p></section>
<section id="match" data-step hidden><h1>Check the number</h1><p>${esc(machine)} shows a number too. Tap Approve on the PC only if it matches this one.</p>
<div class="number" id="number" aria-live="polite"></div><p class="muted">Waiting for the PC.</p></section>
<section id="faceid" data-step hidden><h1>Set up Face ID</h1><p>Canopy will ask for Face ID every time it opens on this phone.</p>
<label class="row" for="remember"><span>Remember this phone<small>Off: it signs out when Canopy closes, and pairing starts over.</small></span><input type="checkbox" id="remember" checked></label>
<button id="setup" type="button">Set up Face ID</button></section>
<section id="done" data-step hidden><h1>Paired</h1><p>To open Canopy like an app, tap Share, then Add to Home Screen. It will be called ${esc(appName(machine))}.</p>
<button id="open" type="button">Open Canopy</button></section>` });

export const unlockPage = (machine) => page({ machine, title: `Unlock ${appName(machine)}`, script: UNLOCK_JS, body: `
<section id="lock" data-step><h1>${esc(machine)}</h1><p class="muted">Canopy on this PC is locked.</p>
<button id="unlock" type="button">Unlock with Face ID</button></section>` });
