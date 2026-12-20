import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { addAccount, removeAccount, renameAccount, signInConnector, signOutConnector, statusText } from './api';
import type { Connector, ConnectorAccount } from './api';
import { ConnectorIcon } from './ConnectorIcon';
import { useEngines } from '../ModelPicker';
import { maskEmail, showsSignedIn, visibleAccounts } from './accounts';
import { readSettings } from '../Settings';
import { SignInPanel, useSignIn } from './useSignIn';
import { putSetup } from '../setup/api';

/** statusText with emails masked when Settings asks for it. */
const shownStatus = (s: Connector['status']) => (readSettings().providers?.maskEmails ? maskEmail(statusText(s)) : statusText(s));

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

/** Sign in / Sign out for one account, shared by the single-account connector row and AccountRow. */
export function SignControls({ c, a, si, busy, onSignOut }: { c: Connector; a: ConnectorAccount; si: ReturnType<typeof useSignIn>; busy: boolean; onSignOut: () => void }) {
  const s = a.status;
  return showsSignedIn(s, si.phase) ? (
    <button type="button" className="pv-ghost" disabled={busy} onClick={() => { if (window.confirm(`Sign out of ${a.name}? This signs the ${c.name} CLI out for the whole computer, terminal included.`)) { si.reset(); onSignOut(); } }}>Sign out</button>
  ) : (
    <SignInPanel label="Sign in" className="pv-ghost" phase={si.phase} error={si.error} prompt={si.prompt} onClick={() => void si.start()}
      disabled={!s.installed || !!s.pending} title={s.installed ? `Sign in to ${a.name}` : `Install ${c.name} first`} />
  );
}

/** One named sign-in under a CLI connector: click the name to rename it. */
function AccountRow({ c, a, onChange }: { c: Connector; a: ConnectorAccount; onChange: () => Promise<void> }) {
  const [name, setName] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const si = useSignIn(c.id, () => void onChange(), a.default ? undefined : a.id);
  const s = a.status;
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); await onChange(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const saveName = () => {
    const v = name?.trim();
    setName(null);
    if (v && v !== a.name) void act(() => renameAccount(c.id, a.id, v));
  };
  return (
    <div className="pv-row cn-acct" data-testid={`account-${a.id}`}>
      <div className="min-w-0">
        {name === null ? (
          <button type="button" className="cn-acct-name" title="Rename this account" onClick={() => setName(a.name)}>{a.name}</button>
        ) : (
          <input className="st-input cn-acct-input" aria-label={`Name for ${c.name} account`} autoFocus value={name} maxLength={60}
            onChange={(e) => setName(e.target.value)} onBlur={saveName}
            onKeyDown={(e) => { if (e.key === 'Enter') saveName(); if (e.key === 'Escape') setName(null); }} />
        )}
        <p className="pv-sub" style={{ marginTop: 2 }}>{shownStatus(s)}</p>
        {(err || s.error) && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{err || s.error}</p>}
      </div>
      <div className="pv-controls">
        <SignControls c={c} a={a} si={si} busy={busy} onSignOut={() => void act(() => signOutConnector(c.id, a.id))} />
        {!a.default && <button type="button" className="pv-ghost" disabled={busy} title={`Sign out and remove ${a.name}`} onClick={() => void act(() => removeAccount(c.id, a.id))}>Remove</button>}
      </div>
    </div>
  );
}

/** Add account: creates the slot, starts its sign-in and drops the slot again when sign-in fails. Errors go to setErr. */
export function useAddAccount(c: Connector, onChange: () => Promise<void>, setErr: (e: string) => void) {
  const [addId, setAddId] = useState<string | null>(null);
  const addSi = useSignIn(c.id, () => { void onChange().then(() => setAddId(null)); });
  useEffect(() => {
    if (addId && addSi.phase === 'error') {
      const id = addId;
      setErr(addSi.error || 'Could not add the account.');
      setAddId(null);
      void removeAccount(c.id, id).catch(() => undefined).then(() => onChange());
    }
  }, [addId, addSi.phase, addSi.error, c.id, onChange, setErr]);
  const add = async () => {
    setErr('');
    try {
      const r = await addAccount(c.id, `Account ${visibleAccounts(c.accounts).length + 1}`);
      setAddId(r.id);
      void addSi.start(r.id);
    } catch (e) { setErr(msg(e)); }
  };
  return { addId, addSi, add };
}

/** A CLI connector. One account sits on the connector row; more accounts list under it. Claude and Codex can add more. */
export function CliConnector({ c, onChange, lead, badge, testId }: { c: Connector; onChange: () => Promise<void>; lead?: ReactNode; badge?: ReactNode; testId?: string }) {
  const { engines } = useEngines();
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const n = c.group === 'Models' && c.status.installed ? engines.find((x) => x.id === c.id)?.models.length ?? 0 : 0;
  const { addId, addSi, add } = useAddAccount(c, onChange, setErr);
  const visible = visibleAccounts(c.accounts).filter((a) => a.id !== addId);
  const single = visible.length === 1 ? visible[0] : null;
  const si = useSignIn(c.id, () => void onChange());
  const signOut = async () => {
    setBusy(true); setErr('');
    try { await signOutConnector(c.id, single?.id); await onChange(); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const status = single?.status ?? c.status;
  const sub = !c.status.installed ? shownStatus(c.status)
    : [n > 0 && `${n} ${n === 1 ? 'model' : 'models'}`, single ? shownStatus(status) : `${visible.length} accounts`].filter(Boolean).join(' · ');
  const shownErr = err || (single ? status.error : '');
  const body = (
    <>
      <div className="pv-row pv-wrap" data-testid={`connector-${c.id}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[length:var(--fs-body)] font-semibold text-text">{c.name}{badge}</div>
            <p className="pv-sub" style={{ marginTop: 0 }}>{sub}</p>
            {shownErr && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{shownErr}</p>}
          </div>
        </div>
        <div className="pv-controls">
          {lead}
          {single && c.status.installed && <SignControls c={c} a={single} si={si} busy={busy} onSignOut={() => void signOut()} />}
          {addId && addSi.phase === 'waiting' && <SignInPanel label="Add account" phase="waiting" error="" prompt={addSi.prompt} onClick={() => undefined} />}
          {c.multiAccount && c.status.installed && !addId && <button type="button" className="pv-ghost" onClick={() => void add()}>Add account</button>}
        </div>
      </div>
      {c.status.installed && !single && visible.map((a) => <AccountRow key={a.id} c={c} a={a} onChange={onChange} />)}
    </>
  );
  return testId ? <div className="pv-prov" data-testid={testId}>{body}</div> : body;
}

/** Admin settings for an OAuth connector that reports configured:false. Saves integrations.<id>, then the connector reloads as a normal Sign in row. */
function AdminForm({ c, onChange }: { c: Connector; onChange: () => Promise<void> }) {
  const fields = c.adminFields ?? [];
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const ready = fields.every((f) => !f.required || (vals[f.key] ?? '').trim());
  const save = async () => {
    setBusy(true); setErr('');
    try {
      const cfg: Record<string, string | number> = {};
      for (const f of fields) {
        const v = (vals[f.key] ?? '').trim();
        if (!v) continue;
        if (f.type !== 'number') cfg[f.key] = v;
        else if (/^\d{1,5}$/.test(v)) cfg[f.key] = Number(v);
        else throw new Error(`${f.label} must be a number.`);
      }
      await putSetup({ integrations: { [c.id]: cfg } });
      await onChange();
    } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  return (
    <form className="pv-row pv-row-stack" aria-label={`${c.name} settings`} data-testid={`admin-${c.id}`} onSubmit={(e) => { e.preventDefault(); if (ready) void save(); }}>
      <p className="pv-sub" style={{ marginTop: 0 }}>Admin settings for {c.name}. Saved on this computer, then Sign in works.</p>
      {fields.map((f) => (
        <label key={f.key} className="flex flex-col gap-1 text-[length:var(--fs-meta)] text-text-2">
          {f.label}{f.required ? '' : ' (optional)'}
          <input className="st-input" type={f.type === 'secret' ? 'password' : 'text'} inputMode={f.type === 'number' ? 'numeric' : undefined} autoComplete="off"
            value={vals[f.key] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
        </label>
      ))}
      {err && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{err}</p>}
      <div><button type="submit" className="pv-ghost" disabled={busy || !ready}>Save settings</button></div>
    </form>
  );
}

export function Row({ c, onChange, lead }: { c: Connector; onChange: () => Promise<void>; lead?: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const s = c.status;
  const { engines } = useEngines();
  const n = c.group === 'Models' && s.installed && !s.pending ? engines.find((x) => x.id === c.id)?.models.length ?? 0 : 0;
  const cli = c.auth === 'cli-login' || c.auth === 'oauth';
  const si = useSignIn(c.id, () => void onChange());
  const needsForm = c.auth === 'token' && c.fields.length > 0;
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); await onChange(); setOpen(false); setVals({}); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const signIn = () => (needsForm && !open ? setOpen(true) : void act(() => signInConnector(c.id, vals)));
  const shownErr = cli ? err || (si.phase === 'error' ? '' : s.error) : err || s.error;
  const admin = s.configured === false && !!c.adminFields?.length;
  return (
    <>
    <div className="pv-row pv-wrap" data-testid={`connector-${c.id}`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
        <div className="min-w-0">
          <div className="text-[length:var(--fs-body)] font-semibold text-text">{c.name}</div>
          <p className="pv-sub" style={{ marginTop: 0 }}>{n > 0 ? `${n} ${n === 1 ? 'model' : 'models'}` : shownStatus(s)}{c.perDevice && ' · this device only'}</p>
          {shownErr && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{shownErr}</p>}
        </div>
      </div>
      <div className="pv-controls">
        {lead}
        {open && needsForm && (
          <form className="cn-form" onSubmit={(e) => { e.preventDefault(); void act(() => signInConnector(c.id, vals)); }}>
            {c.fields.map((f) => (
              <input key={f.key} className="st-input" aria-label={f.label} placeholder={f.label} type={f.type === 'secret' ? 'password' : 'text'} autoComplete="off"
                value={vals[f.key] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
            ))}
          </form>
        )}
        {admin ? null : showsSignedIn(s, si.phase) ? (
          <button type="button" className="pv-ghost" disabled={busy || !s.installed} title={s.installed ? `Sign out of ${c.name}` : `${c.name} is not installed`} onClick={() => { si.reset(); void act(() => signOutConnector(c.id)); }}>Sign out</button>
        ) : cli ? (
          <SignInPanel label="Sign in" className="pv-ghost" phase={si.phase} error={si.error} prompt={si.prompt} onClick={() => void si.start()}
            disabled={!s.installed || !!s.pending} title={s.installed ? `Sign in to ${c.name}` : `Install ${c.name} first`} />
        ) : (
          <button type="button" className="pv-ghost" disabled={busy || !s.installed || !!s.pending} title={s.installed ? `Sign in to ${c.name}` : `Install ${c.name} first`} onClick={signIn}>
            {s.pending ? 'Signing in' : open && needsForm ? 'Connect' : 'Sign in'}
          </button>
        )}
      </div>
    </div>
    {admin && <AdminForm c={c} onChange={onChange} />}
    </>
  );
}
