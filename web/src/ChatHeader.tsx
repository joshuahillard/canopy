import { useEffect, useRef, useState, type ReactNode } from 'react';
import { BookmarkPlus, FileDiff, Folder, GitBranch, KanbanSquare, Link2, MoreHorizontal, Network, Pencil, Pin, Download, Star, Users, type LucideIcon } from 'lucide-react';
import { Button, IconButton } from './ui';
import { Menu, type MenuEntry } from './ui/Menu';
import { StatusBadge, type Status } from './StatusBadge';
import { updateSession } from './api';
import { TEAM } from './team';
import { baseName } from './sidebarRows';
import { setMark, useChatMarks } from './qol/chatMarks';
import { ExportMenu } from './qol/ExportMenu';
import type { ExportMeta, ExportRow } from './qol/exportChat';
import { useAccountOf } from './customers/accounts';
import { useVault } from './vault/store';
import { useConnectors } from './connectors/api';
import { modelLabel } from './Sidebar';
import { errorText } from './Composer';

const STATES: Status[] = ['working', 'waiting', 'done', 'idle', 'stale', 'ended'];
/** The chat's live state as a StatusBadge word: what the session reports, else idle. */
export const liveState = (raw?: string | null): Status => STATES.includes(raw as Status) ? raw as Status : raw === 'starting' ? 'working' : raw === 'error' ? 'stale' : 'idle';

const Chip = ({ icon: Icon, name, title, children }: { icon?: LucideIcon; name: string; title?: string; children: ReactNode }) =>
  <span title={title} className={`aw-chip aw-chip-${name}`}>{Icon && <Icon size={14} aria-hidden />}<span className="truncate">{children}</span></span>;

export function ChatHeader({ cwd, branch, model, status, title, loading, liveId, chatKey, canopyOpen, onToggleCanopy, onUpdated, exportData, onFiles, extra, meta }: {
  extra?: ReactNode; meta?: string; cwd?: string | null; branch?: string | null; model?: string | null; status: Status;
  title: string; loading: boolean; liveId: string | null; chatKey?: string; canopyOpen?: boolean; onToggleCanopy?: () => void; onUpdated: () => void;
  exportData: () => { meta: ExportMeta; rows: ExportRow[] }; onFiles?: () => void;
}) {
  const account = useAccountOf()(cwd);
  const mark = useChatMarks()[chatKey ?? ''] ?? {};
  const vault = useVault();
  const { list } = useConnectors();
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(title);
  const [savedTitle, setSavedTitle] = useState(title);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  useEffect(() => { setSavedTitle(title); }, [title]);
  const head = useRef<HTMLElement>(null);
  const ghosts = useRef<HTMLSpanElement>(null);
  const share = useRef<HTMLDivElement>(null);
  const wasEditing = useRef(false);
  // Closing the editor (Esc, Cancel or Save) returns focus to the overflow menu that opened it.
  useEffect(() => {
    if (wasEditing.current && !editing) head.current?.querySelector<HTMLElement>('[aria-label="More chat actions"]')?.focus();
    wasEditing.current = editing;
  }, [editing]);
  const rename = async () => {
    if ((!liveId && !chatKey) || !draft.trim() || saving) return;
    setSaving(true); setError('');
    try {
      if (liveId) { await updateSession(liveId, { title: draft.trim() }); if (chatKey) setMark(chatKey, { title: undefined }); onUpdated(); } else setMark(chatKey!, { title: draft.trim() });
      setSavedTitle(draft.trim()); setEditing(false);
    }
    catch (e) { setError(`Could not rename chat: ${errorText(e)}`); }
    finally { setSaving(false); }
  };

  const item = (value: string, label: string, Icon: LucideIcon): MenuEntry => ({ value, label, icon: <Icon size={16} /> });
  const groups: MenuEntry[][] = [
    [!TEAM && (liveId || chatKey) && item('__rename', 'Rename', Pencil), !TEAM && chatKey && item('__pin', mark.pinned ? 'Unpin from top' : 'Pin to top', Pin), onFiles && item('__files', 'Files', FileDiff)],
    [!TEAM && vault.name && vault.ok && item('__vault', 'Save to vault', BookmarkPlus), !TEAM && vault.path && vault.ok && item('__board', 'Open board card', KanbanSquare),
      !TEAM && chatKey && list?.find((c) => c.id === 'linear')?.status.signedIn && item('__linear', 'Open in Linear', Link2)],
    [item('__export', 'Export chat', Download)],
  ].map((g) => g.filter(Boolean) as MenuEntry[]).filter((g) => g.length);
  const entries = groups.flatMap((g, i) => i ? [{ heading: '' }, ...g] : g);
  const onSelect = (value: string) => {
    if (value === '__rename') { setDraft(savedTitle); setEditing(true); }
    else if (value === '__pin' && chatKey) setMark(chatKey, { pinned: !mark.pinned });
    else if (value === '__files') onFiles?.();
    else if (value === '__export') share.current?.querySelector('button')?.click();
    else ghosts.current?.querySelector<HTMLElement>(`[data-ghost="${value.slice(2)}"]`)?.click();
  };

  return <>
    <header ref={head} className="aw-chat-head relative z-20">
      {editing ? <form className="flex min-w-0 flex-1 items-center gap-2" onSubmit={(e) => { e.preventDefault(); void rename(); }}>
        <input aria-label="Chat title" autoFocus value={draft} disabled={saving} onChange={(e) => setDraft(e.target.value)} maxLength={120} onKeyDown={(e) => { if (e.key === 'Escape') { e.preventDefault(); setEditing(false); } }} className="min-w-0 flex-1 rounded border border-border bg-raised px-2 py-1 text-base text-text" />
        <Button type="submit" disabled={saving || !draft.trim()}>Save</Button><Button disabled={saving} onClick={() => setEditing(false)}>Cancel</Button>
      </form> : <>
        <h1 title={savedTitle} className="aw-chat-title">{savedTitle}</h1>
        <div className="aw-chips">
          {meta ? <span title={meta} className="aw-chip aw-chip-meta"><span className="truncate">{meta}</span></span> : <>
            {cwd && <Chip icon={Folder} name="folder" title={cwd}>{baseName(cwd)}</Chip>}
            {branch && <Chip icon={GitBranch} name="branch" title={`Branch ${branch}`}>{branch}</Chip>}
            {account && <Chip icon={Users} name="account" title={`Account ${account.key}`}>{account.key}</Chip>}
            {model && <Chip name="model" title="Model that ran">{modelLabel(model)}</Chip>}
            <span className="aw-chip aw-chip-state"><StatusBadge status={status} /></span>
          </>}
        </div>
      </>}
      <div className="aw-chat-actions">
        {/* Kept mounted while loading or renaming so palette export commands always have a listener. */}
        <div ref={share} className="contents"><ExportMenu data={exportData} hidden={editing} waiting={loading} /></div>
        {!TEAM && chatKey && !editing && <IconButton icon={Star} label={mark.starred ? 'Remove star' : 'Star chat'} active={!!mark.starred} className={mark.starred ? 'aw-starred' : undefined} onClick={() => setMark(chatKey, { starred: !mark.starred })} />}
        {onToggleCanopy && <IconButton icon={Network} label="Canopy" className="aw-canopy-opener" aria-expanded={!!canopyOpen} aria-controls="aw-canopy-panel"
          title={canopyOpen ? 'Hide Canopy panel' : 'Show Canopy panel'} onClick={onToggleCanopy} />}
        <Menu iconOnly label="More chat actions" trigger={<MoreHorizontal size={16} />} entries={entries} onSelect={onSelect} width={220} />
        {/* Dialog owners stay mounted so their dialogs and palette listeners work; the menu clicks their hidden buttons. */}
        <span ref={ghosts} className="contents">{!editing && extra}</span>
      </div>
    </header>
    {error && <p role="alert" className="px-6 py-1 text-[length:var(--fs-body)] text-stale">{error}</p>}
  </>;
}
