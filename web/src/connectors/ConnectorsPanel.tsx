import { useState } from 'react';
import { addAccount, removeAccount, renameAccount, signInConnector, signOutConnector, statusText, useConnectors } from './api';
import type { Connector, ConnectorAccount } from './api';
import { ConnectorIcon } from './ConnectorIcon';
import { useEngines } from '../ModelPicker';
import { SignInPanel, useSignIn } from './useSignIn';

const msg = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong.');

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
        <p className="pv-sub" style={{ marginTop: 2 }}>{statusText(s)}</p>
        {(err || s.error) && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{err || s.error}</p>}
      </div>
      <div className="pv-controls">
        {s.signedIn && si.phase !== 'done' ? (
          <button type="button" className="pv-ghost" disabled={busy} onClick={() => void act(() => signOutConnector(c.id, a.id))}>Sign out</button>
        ) : (
          <SignInPanel label="Sign in" className="pv-ghost" phase={si.phase} error={si.error} prompt={si.prompt} onClick={() => void si.start()}
            disabled={!s.installed || !!s.pending} title={s.installed ? `Sign in to ${a.name}` : `Install ${c.name} first`} />
        )}
        {!a.default && <button type="button" className="pv-ghost" disabled={busy} title={`Sign out and remove ${a.name}`} onClick={() => void act(() => removeAccount(c.id, a.id))}>Remove</button>}
      </div>
    </div>
  );
}

/** A CLI connector with its accounts listed under it. Claude and Codex can add more. */
function CliConnector({ c, onChange }: { c: Connector; onChange: () => Promise<void> }) {
  const { engines } = useEngines();
  const [err, setErr] = useState('');
  const n = c.group === 'Models' && c.status.installed ? engines.find((x) => x.id === c.id)?.models.length ?? 0 : 0;
  const { accounts } = c;
  const add = async () => {
    setErr('');
    try { await addAccount(c.id, `Account ${accounts.length + 1}`); await onChange(); } catch (e) { setErr(msg(e)); }
  };
  return (
    <>
      <div className="pv-row" data-testid={`connector-${c.id}`}>
        <div className="flex min-w-0 items-center gap-3">
          <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
          <div className="min-w-0">
            <div className="text-[length:var(--fs-body)] font-semibold text-text">{c.name}</div>
            <p className="pv-sub" style={{ marginTop: 0 }}>
              {!c.status.installed ? statusText(c.status) : [n > 0 && `${n} ${n === 1 ? 'model' : 'models'}`, `${accounts.length} ${accounts.length === 1 ? 'account' : 'accounts'}`].filter(Boolean).join(' · ')}
            </p>
            {err && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{err}</p>}
          </div>
        </div>
        {c.multiAccount && c.status.installed && (
          <div className="pv-controls"><button type="button" className="pv-ghost" onClick={() => void add()}>Add account</button></div>
        )}
      </div>
      {c.status.installed && accounts.map((a) => <AccountRow key={a.id} c={c} a={a} onChange={onChange} />)}
    </>
  );
}

function Row({ c, onChange }: { c: Connector; onChange: () => Promise<void> }) {
  const [open, setOpen] = useState(false);
  const [vals, setVals] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const s = c.status;
  const { engines } = useEngines();
  const n = c.group === 'Models' && s.installed && !s.pending ? engines.find((x) => x.id === c.id)?.models.length ?? 0 : 0;
  const cli = c.auth === 'cli-login';
  const si = useSignIn(c.id, () => void onChange());
  const needsForm = c.auth === 'token' && c.fields.length > 0;
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true); setErr('');
    try { await fn(); await onChange(); setOpen(false); setVals({}); } catch (e) { setErr(msg(e)); } finally { setBusy(false); }
  };
  const signIn = () => (needsForm && !open ? setOpen(true) : void act(() => signInConnector(c.id, vals)));
  const shownErr = cli ? err : err || s.error;
  return (
    <div className="pv-row" data-testid={`connector-${c.id}`}>
      <div className="flex min-w-0 items-center gap-3">
        <span className="pv-tile"><ConnectorIcon id={c.id} icon={c.icon} /></span>
        <div className="min-w-0">
          <div className="text-[length:var(--fs-body)] font-semibold text-text">{c.name}</div>
          <p className="pv-sub" style={{ marginTop: 0 }}>{n > 0 ? `${n} ${n === 1 ? 'model' : 'models'}` : statusText(s)}{c.perDevice && ' · this device only'}</p>
          {shownErr && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{shownErr}</p>}
        </div>
      </div>
      <div className="pv-controls">
        {open && needsForm && (
          <form className="cn-form" onSubmit={(e) => { e.preventDefault(); void act(() => signInConnector(c.id, vals)); }}>
            {c.fields.map((f) => (
              <input key={f.key} className="st-input" aria-label={f.label} placeholder={f.label} type={f.type === 'secret' ? 'password' : 'text'} autoComplete="off"
                value={vals[f.key] ?? ''} onChange={(e) => setVals((v) => ({ ...v, [f.key]: e.target.value }))} />
            ))}
          </form>
        )}
        {s.signedIn && si.phase !== 'done' ? (
          <button type="button" className="pv-ghost" disabled={busy || !s.installed} title={s.installed ? `Sign out of ${c.name}` : `${c.name} is not installed`} onClick={() => void act(() => signOutConnector(c.id))}>Sign out</button>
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
  );
}

/** Settings > Connections: connectors grouped by `group`. */
export function ConnectorsPanel() {
  const { list, error, reload } = useConnectors();
  const groups = [...new Set(list?.map((c) => c.group))];
  return (
    <section className="flex flex-col gap-2" aria-label="Connectors">
      <h4 className="text-[length:var(--fs-body)] font-semibold text-text">Connectors</h4>
      {error && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{error}</p>}
      {groups.map((g) => (
        <div key={g} className="flex flex-col gap-1">
          <span className="text-[length:var(--fs-meta)] text-text-3">{g}</span>
          <div className="pv-card" data-testid={`connectors-${g}`}>
            {list?.filter((c) => c.group === g).map((c) => c.auth === 'cli-login'
              ? <CliConnector key={c.id} c={c} onChange={() => reload()} />
              : <Row key={c.id} c={c} onChange={() => reload()} />)}
          </div>
        </div>
      ))}
      {!list && !error && <div className="pv-card"><div className="pv-row text-[length:var(--fs-meta)] text-text-2">Loading</div></div>}
    </section>
  );
}
