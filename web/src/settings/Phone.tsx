// Settings > Phone access: pair a phone by QR code and a matched number, and manage paired phones.
import { useCallback, useEffect, useState } from 'react';
import { Smartphone, Trash2 } from 'lucide-react';
import QRCode from 'qrcode';
import { Button } from '../ui';
import { call, Hint } from './ui';

type PhoneRow = { id: string; name: string; remember: boolean; created: string; lastUsed: string | null; signedIn: boolean };
type LogEntry = { at: string; event: string; phone?: string; reason?: string };
type Pending = { state: 'none' | 'waiting' | 'claimed' | 'approved'; number?: string | null; expires?: string };

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }) : 'Never');
const left = (iso?: string) => { const s = Math.max(0, Math.round((Date.parse(iso ?? '') - Date.now()) / 1000)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };

export function PhoneSection() {
  const [host, setHost] = useState<string | null>(null);
  const [phones, setPhones] = useState<PhoneRow[] | null>(null);
  const [qr, setQr] = useState('');
  const [pending, setPending] = useState<Pending>({ state: 'none' });
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [confirm, setConfirm] = useState<string | null>(null);
  const [, tick] = useState(0);
  const [log, setLog] = useState<LogEntry[]>([]);

  const load = useCallback(async () => {
    const r = await call<{ host: string; phones: PhoneRow[] }>('/api/phones');
    const l = await call<{ entries: LogEntry[] }>('/api/phones/log');
    if (l.ok && l.data) setLog(l.data.entries.slice(0, 10));
    if (r.ok && r.data) { setHost(r.data.host); setPhones(r.data.phones); setError(''); return r.data.phones.length; }
    setError(r.error ?? 'Could not load phones.');
    return null;
  }, []);
  useEffect(() => { void load(); }, [load]);

  // While a code is on screen, follow the pairing once a second.
  useEffect(() => {
    if (!qr) return;
    let seen: Pending['state'] = 'waiting';
    const before = phones?.length ?? 0;
    const t = setInterval(async () => {
      tick((n) => n + 1);
      const r = await call<Pending>('/api/phone/pair');
      if (!r.ok || !r.data) return;
      if (r.data.state === 'none') {
        setQr(''); setPending({ state: 'none' });
        const count = await load();
        setNotice(count !== null && count > before ? 'Phone paired.' : seen === 'approved' ? 'Unlock setup did not finish on the phone. Add the phone again.' : 'The code expired or was cancelled.');
        return;
      }
      seen = r.data.state;
      setPending(r.data);
    }, 1000);
    return () => clearInterval(t);
  }, [qr, load]); // eslint-disable-line react-hooks/exhaustive-deps

  const add = async () => {
    setError(''); setNotice('');
    const r = await call<{ url: string; expires: string }>('/api/phone/pair', 'POST');
    if (!r.ok || !r.data) return setError(r.error ?? 'Could not start pairing.');
    setPending({ state: 'waiting', expires: r.data.expires });
    setQr(await QRCode.toDataURL(r.data.url, { errorCorrectionLevel: 'M', margin: 2, width: 232 }));
  };
  const decide = async (approve: boolean) => {
    const r = await call<{ state: string }>('/api/phone/pair/decide', 'POST', { approve });
    if (!r.ok) { setQr(''); setPending({ state: 'none' }); return setError(r.error ?? 'Could not answer the phone.'); }
    if (!approve) { setQr(''); setPending({ state: 'none' }); setNotice('Phone denied. That counts as a failed try.'); }
  };
  const cancel = async () => { await call('/api/phone/pair', 'DELETE'); setQr(''); setPending({ state: 'none' }); };
  const remove = async (id: string) => {
    const r = await call(`/api/phones/${id}`, 'DELETE');
    if (!r.ok) setError(r.error ?? 'Could not remove the phone.');
    setConfirm(null); void load();
  };
  const signOut = async () => { const r = await call('/api/phones/signout', 'POST'); setNotice(r.ok ? 'Every phone is signed out. They need to unlock again to open Canopy.' : r.error ?? 'Could not sign out.'); void load(); };

  return (
    <>
      <Hint>Open Canopy on your phone (iPhone or Android) from anywhere through Tailscale. A phone is added only here, on this PC, and asks for Face ID, Touch ID, fingerprint or passcode every time it opens Canopy.</Hint>
      {error && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{error}</p>}
      {notice && <p role="status" className="text-[length:var(--fs-meta)] text-text">{notice}</p>}

      <section className="flex flex-col gap-2">
        <div className="pv-card">
          <div className="pv-row">
            <div className="min-w-0">
              <div className="text-[length:var(--fs-body)] font-semibold text-text">Address</div>
              <p className="pv-sub" style={{ marginTop: 0 }}>{host === null ? 'Checking Tailscale' : host ? `https://${host}` : 'Tailscale is not running or not signed in on this PC.'}</p>
            </div>
            <div className="pv-controls">
              {!qr && <Button variant="primary" icon={Smartphone} disabled={!host} onClick={() => void add()}>Add phone</Button>}
            </div>
          </div>
          {qr && (
            <div className="pv-row ph-pair" data-testid="phone-pairing">
              {pending.state === 'claimed' && pending.number ? (
                <div className="flex flex-col gap-3">
                  <div className="text-[length:var(--fs-body)] font-semibold text-text">Does your phone show this number?</div>
                  <div className="ph-number" aria-live="polite">{pending.number.slice(0, 3)} {pending.number.slice(3)}</div>
                  <div className="flex gap-2">
                    <Button variant="primary" onClick={() => void decide(true)}>Approve</Button>
                    <Button onClick={() => void decide(false)}>Deny</Button>
                  </div>
                  <Hint>Approve only if the numbers match. If you did not just scan the code, tap Deny.</Hint>
                </div>
              ) : pending.state === 'approved' ? (
                <div className="flex flex-col gap-2">
                  <div className="text-[length:var(--fs-body)] font-semibold text-text">Approved</div>
                  <Hint>Finish on the phone: tap Set up phone unlock.</Hint>
                </div>
              ) : (
                <div className="flex items-center gap-6">
                  <img src={qr} width={232} height={232} alt="QR code that opens the pairing page on your phone" className="ph-qr" />
                  <div className="flex flex-col gap-2">
                    <div className="text-[length:var(--fs-body)] font-semibold text-text">Scan with your phone camera</div>
                    <Hint>Turn on Tailscale on the phone first. The code works once and expires in {left(pending.expires)}.</Hint>
                    <div><Button variant="ghost" onClick={() => void cancel()}>Cancel</Button></div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </section>

      <section className="flex flex-col gap-2">
        <div className="flex items-end justify-between gap-4">
          <h4 className="text-[length:var(--fs-body)] font-semibold text-text">Paired phones</h4>
          {!!phones?.length && <button type="button" className="pv-ghost" onClick={() => void signOut()}>Sign out all phones</button>}
        </div>
        <div className="pv-card" data-testid="phones">
          {phones?.map((p) => (
            <div key={p.id} className="pv-row">
              <div className="flex min-w-0 items-center gap-3">
                <span className="pv-tile"><Smartphone size={15} aria-hidden /></span>
                <div className="min-w-0">
                  <div className="text-[length:var(--fs-body)] font-semibold text-text">{p.name}</div>
                  <p className="pv-sub" style={{ marginTop: 0 }}>{p.remember ? 'Remembered' : 'This session only'} · Paired {when(p.created)} · Last used {when(p.lastUsed)}</p>
                </div>
              </div>
              <div className="pv-controls">
                <span className="flex items-center gap-2 text-[length:var(--fs-meta)] text-text-2"><span className={`pv-dot${p.signedIn ? ' is-ok' : ''}`} aria-hidden />{p.signedIn ? 'Signed in' : 'Locked'}</span>
                {confirm === p.id ? (
                  <>
                    <button type="button" className="pv-ghost" onClick={() => void remove(p.id)}>Remove {p.name}?</button>
                    <button type="button" className="pv-ghost" onClick={() => setConfirm(null)}>Cancel</button>
                  </>
                ) : (
                  <button type="button" className="pv-ghost" aria-label={`Remove ${p.name}`} title="Remove this phone" onClick={() => setConfirm(p.id)}><Trash2 size={13} aria-hidden /></button>
                )}
              </div>
            </div>
          ))}
          {phones && !phones.length && <div className="pv-row text-[length:var(--fs-meta)] text-text-2">No phones yet.</div>}
          {!phones && !error && <div className="pv-row text-[length:var(--fs-meta)] text-text-2">Loading</div>}
        </div>
        <Hint>Lost a phone? Remove it here, and remove it in Tailscale to cut it off from every PC.</Hint>
      </section>

      <section className="flex flex-col gap-2">
        <h4 className="text-[length:var(--fs-body)] font-semibold text-text">Recent sign-ins</h4>
        <div className="pv-card" data-testid="phone-log">
          {log.map((e, i) => (
            <div key={`${e.at}-${i}`} className="pv-row">
              <div className="min-w-0">
                <div className="text-[length:var(--fs-body)] text-text" style={/fail|paused|denied/.test(e.event) ? { color: 'var(--stale)' } : undefined}>{e.event[0].toUpperCase() + e.event.slice(1)}{e.phone ? ` · ${e.phone}` : ''}</div>
                {e.reason && <p className="pv-sub" style={{ marginTop: 0 }}>{e.reason}</p>}
              </div>
              <span className="text-[length:var(--fs-meta)] text-text-2">{when(e.at)}</span>
            </div>
          ))}
          {!log.length && <div className="pv-row text-[length:var(--fs-meta)] text-text-2">No sign-ins yet.</div>}
        </div>
      </section>
    </>
  );
}
