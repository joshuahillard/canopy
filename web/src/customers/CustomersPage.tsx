import { useMemo, useState } from 'react';
import { Play, Send } from 'lucide-react';
import { liveKey } from '../api';
import { Button, IconButton } from '../ui';
import { composing } from '../shortcuts';
import { useLiveSessions } from '../useSession';
import { ago, statusColor, statusLabel } from '../sidebarRows';
import { openCustomers, useCustomersRoute } from './route';
import { useAccounts, type Account } from './accounts';
import { startChat } from './startChat';
import { AccountContext } from './AccountContext';
import { WorkTicket } from './AccountStrip';
import { inFolder } from '../projects/folder';

const ACTIONS = [
  { label: 'Track work', prompt: '/foreman:track-customer-work' },
  { label: 'File to CEOPS', prompt: '/foreman:file-to-ceops' },
  { label: 'Intake request', prompt: '/foreman:intake-request' },
  { label: 'Onboarding status', prompt: '/foreman:onboard status' },
];
const counts = (a: Account) => <span className="cu-counts">{a.open} open{a.blocked > 0 && <> · <b>{a.blocked} blocked</b></>}</span>;
const dot = (a: Account) => a.blocked > 0 ? 'var(--stale)' : a.open > 0 ? 'var(--waiting)' : 'var(--working)';

/** Customers page: Foreman accounts on the left, the picked account's actions, new chat, chats and context on the right. */
export function CustomersPage() {
  const { accounts, loaded } = useAccounts();
  const { account: picked } = useCustomersRoute();
  const { sessions } = useLiveSessions();
  const [q, setQ] = useState('');
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);

  const recent = useMemo(() => {
    const last = (a: Account) => Math.max(0, ...sessions.filter((s) => inFolder(s.cwd, a.folder)).map((s) => Date.parse(s.updated)));
    return accounts.map((a) => ({ a, t: last(a) })).filter((x) => x.t > 0).sort((x, y) => y.t - x.t).slice(0, 3).map((x) => x.a);
  }, [accounts, sessions]);
  const rest = useMemo(() => accounts.filter((a) => !recent.includes(a)).sort((a, b) => a.key.localeCompare(b.key)), [accounts, recent]);
  const needle = q.trim().toLowerCase();
  const found = needle ? accounts.filter((a) => a.key.toLowerCase().includes(needle)) : null;
  const current = accounts.find((a) => a.folder === picked) ?? accounts[0] ?? null;
  const chats = useMemo(() => current ? sessions.filter((s) => !s.archived && !s.canopy && inFolder(s.cwd, current.folder)).sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated)) : [], [sessions, current]);

  const run = async (prompt: string) => {
    if (!current || sending) return;
    setSending(true); setError('');
    try { await startChat(current.folder, prompt); setText(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start the chat'); }
    setSending(false);
  };
  const row = (a: Account) => <button key={a.folder} type="button" className={`cu-acct${a.folder === current?.folder ? ' is-on' : ''}`} onClick={() => openCustomers(a.folder)}>
    <span className="cn-dot" style={{ background: dot(a) }} aria-hidden /><span className="cu-name">{a.key}</span>{counts(a)}
  </button>;

  return <div className="cu-page" data-testid="customers-page">
    <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    <nav className="cu-list" aria-label="Accounts">
      <input className="st-input" value={q} aria-label="Filter accounts" placeholder="Filter accounts" onChange={(e) => setQ(e.target.value)} />
      {found ? <>{found.map(row)}{found.length === 0 && <p className="cn-meta">No account matches.</p>}</> : <>
        {recent.length > 0 && <><h2 className="cu-sec">Recent · {recent.length}</h2>{recent.map(row)}</>}
        {rest.length > 0 && <><h2 className="cu-sec">All · {accounts.length}</h2>{rest.map(row)}</>}
      </>}
    </nav>
    {current ? <section className="cu-detail" aria-label={current.key}>
      <div className="cu-head"><h1>{current.key}</h1><span className="cn-meta truncate" title={current.folder}>{current.folder}</span></div>
      <div className="cu-actions" aria-label="Actions">
        <WorkTicket folder={current.folder} />
        {ACTIONS.map((x) => <Button key={x.label} icon={Play} disabled={sending} onClick={() => void run(x.prompt)}>{x.label}</Button>)}
      </div>
      <form className="cg-glass cu-comp" onSubmit={(e) => { e.preventDefault(); if (text.trim()) void run(text.trim()); }}>
        <textarea value={text} placeholder={`New chat for ${current.key}`} aria-label={`New chat for ${current.key}`} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !composing(e.nativeEvent)) { e.preventDefault(); if (text.trim()) void run(text.trim()); } }} />
        <span className="cu-starts">Starts in {current.folder}</span>
        <IconButton type="submit" icon={Send} label="Start chat" disabled={sending || !text.trim()} />
      </form>
      {error && <p role="alert" className="cu-err">{error}</p>}
      <div className="cu-body">
        <div><h2 className="cu-sec">Chats · {chats.length}</h2>
          <ul className="cu-chats" aria-label={`${current.key} chats`}>
            {chats.length === 0 && <li className="cn-meta">No chats for this account yet.</li>}
            {chats.map((s) => { const st = s.status === 'working' || s.status === 'starting' ? 'working' : s.status === 'waiting' ? 'waiting' : 'idle'; return (
              <li key={s.id}><button type="button" className="cn-item" onClick={() => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: liveKey(s.id) }))}>
                <span className="cn-item-top"><span className="truncate cn-text">{s.title ?? 'New chat'}</span><span className="cn-meta">{ago(Date.parse(s.updated), Date.now())}</span></span>
                <span className="cn-meta"><span className="cn-dot" style={{ background: statusColor(st) }} aria-hidden /> {statusLabel(st)}</span>
              </button></li>); })}
          </ul>
        </div>
        <AccountContext folder={current.folder} />
      </div>
    </section> : <p className="cu-empty">{loaded ? 'No Foreman accounts are registered. Add a workspace root in Foreman and its customer folders show up here.' : 'Loading accounts'}</p>}
  </div>;
}
