import { Fragment, useEffect, useMemo, useState } from 'react';
import { Search } from 'lucide-react';
import { GlassOverlay } from '../ui';
import { pickerRows } from './accountRows';
import type { ForemanAccount } from './accountRows';

/** Asks which Foreman customer account a new chat is for. Foreman binds a chat to the folder it starts in. */
export function AccountPicker({ root, accounts, sessions, onPick, onCancel }: {
  root: string; accounts: ForemanAccount[]; sessions: Array<{ cwd: string; updated: string }>;
  onPick: (folder: string) => void; onCancel: () => void;
}) {
  const [q, setQ] = useState('');
  const [idx, setIdx] = useState(0);
  const rows = useMemo(() => pickerRows(root, accounts, sessions, q), [root, accounts, sessions, q]);
  useEffect(() => setIdx(0), [q]);
  useEffect(() => { document.getElementById(`account-opt-${idx}`)?.scrollIntoView({ block: 'nearest' }); }, [idx, rows]);
  const onKey = (e: React.KeyboardEvent) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); setIdx((i) => Math.min(rows.length - 1, i + 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setIdx((i) => Math.max(0, i - 1)); }
    else if (e.key === 'Enter' && rows[idx]) { e.preventDefault(); onPick(rows[idx].folder); }
  };
  return (
    <GlassOverlay open onClose={onCancel} label="Choose an account">
      <div className="flex items-center gap-2.5 border-b border-border px-4 py-3.5">
        <Search size={16} className="shrink-0 text-text-3" aria-hidden />
        <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={onKey} placeholder="Which account is this chat for?" role="combobox"
          aria-label="Account" aria-expanded="true" aria-controls="account-list" aria-autocomplete="list" aria-activedescendant={rows[idx] ? `account-opt-${idx}` : undefined} spellCheck={false}
          className="w-full bg-transparent text-[length:var(--fs-title)] text-text outline-none placeholder:text-text-3" />
      </div>
      <ul id="account-list" role="listbox" aria-label="Accounts" className="max-h-[60vh] overflow-y-auto p-1">
        {rows.length === 0 && <li role="presentation" className="px-3 py-2 text-[length:var(--fs-body)] text-text-2">No account matches.</li>}
        {rows.map((r, i) => (
          <Fragment key={`${r.section}/${r.folder}`}>
            {(i === 0 || rows[i - 1].section !== r.section) && <li role="presentation" className="px-3 pb-1 pt-2 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-2">{r.section}</li>}
            <li id={`account-opt-${i}`} role="option" aria-selected={i === idx} onMouseMove={() => setIdx(i)} onClick={() => onPick(r.folder)}
              className={`cursor-pointer rounded-[var(--radius-s)] px-3 py-1.5 ${i === idx ? 'bg-hover' : ''}`}>
              <div className="truncate text-[length:var(--fs-body)] text-text">{r.key}</div>
              <div className="truncate text-[length:var(--fs-meta)] text-text-2">{r.note}</div>
            </li>
          </Fragment>
        ))}
      </ul>
      <div className="flex items-center justify-between border-t border-border px-4 py-2 text-[length:var(--fs-meta)] text-text-2">
        <span>{accounts.length} accounts, type to filter</span>
        <span>Enter to open, Esc to cancel</span>
      </div>
    </GlassOverlay>
  );
}
