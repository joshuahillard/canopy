import { useState, type FormEvent } from 'react';
import { MessageSquare, Plus, Users } from 'lucide-react';
import { Button } from '../ui';
import { useAccounts, useAccountOf } from './accounts';
import { startChat } from './startChat';

/** "Work a ticket": a button that turns into a small id input, then starts /ceops-foreman <id> in the account folder. */
export function WorkTicket({ folder }: { folder: string }) {
  const [open, setOpen] = useState(false);
  const [id, setId] = useState('');
  const [error, setError] = useState('');
  const go = (e: FormEvent) => {
    e.preventDefault();
    const t = id.trim();
    if (!t) return;
    setError('');
    startChat(folder, `/ceops-foreman ${t}`).then(() => { setId(''); setOpen(false); }, (err) => setError(err instanceof Error ? err.message : 'Could not start the chat'));
  };
  if (!open) return <Button icon={MessageSquare} onClick={() => setOpen(true)}>Work a ticket</Button>;
  return <form className="cu-ticket" onSubmit={go}>
    <input className="st-input" autoFocus value={id} aria-label="CEOPS or Zendesk ticket id" placeholder="CEOPS or Zendesk id" onChange={(e) => setId(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } }} />
    <Button type="submit" variant="primary" disabled={!id.trim()}>Work it</Button>
    {error && <span role="alert" className="cu-err">{error}</span>}
  </form>;
}

/** Shows the Account tab of the Canopy panel, opening the panel first when it is closed. */
function showAccountPanel() {
  if (!document.querySelector('aside[aria-label="Canopy panel"]')) document.querySelector<HTMLElement>('.aw-canopy-opener')?.click();
  window.dispatchEvent(new Event('canopy:account-panel'));
}

/** Account strip at the top of a customer chat: name, open and blocked counts, Work a ticket, Account context, New chat for <account>. Renders nothing for non-account chats. */
export function AccountStrip({ cwd }: { cwd?: string | null }) {
  const { accounts } = useAccounts();
  const account = useAccountOf()(cwd);
  const stats = accounts.find((a) => a.folder === account?.folder);
  if (!account) return null;
  return <div className="cu-strip" aria-label="Account">
    <b>{account.key}</b>
    {stats && <span className="cu-counts">{stats.open} open · {stats.blocked} blocked</span>}
    <WorkTicket folder={account.folder} />
    <Button icon={Users} onClick={showAccountPanel}>Account context</Button>
    <Button icon={Plus} onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd: account.folder } }))}>New chat for {account.key}</Button>
  </div>;
}
