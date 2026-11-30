import { useEffect, useRef, useCallback } from 'react';
import type { KeyboardEvent } from 'react';
import { motion, useReducedMotion } from 'motion/react';
import { Archive, ArchiveRestore, ArrowRightLeft, Folder, FolderMinus, Pencil, Trash2, X } from 'lucide-react';
import { leafIn } from './ui/motion';
import { BodyPortal, Menu as KitMenu } from './ui';
import type { LiveSessionInfo } from './api';
import { hostLabel } from './machines';
import { MarkMenuItems } from './qol/MarkUI';
import type { Project } from './sidebarRows';
import { usePlaced } from './projects/ProjectRow';

export const itemCls = 'flex h-[var(--control-h-lg)] w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[length:var(--fs-body)] text-text hover:bg-hover';
export const navCls = 'flex h-[30px] w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[13px] hover:bg-hover';
export function useOutside(ref: React.RefObject<HTMLElement | null>, close: () => void) {
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const down = (e: MouseEvent) => {
      // A submenu is portaled out of ref; a click in it counts as inside only when a trigger in ref owns it.
      const menu = (e.target as Element).closest?.('[role=menu]');
      const owned = menu?.id && ref.current?.querySelector(`[aria-controls="${CSS.escape(menu.id)}"]`);
      // The trigger toggles the menu itself; closing here too would reopen it on click.
      if (!ref.current?.contains(e.target as Node) && !owned && !(e.target as Element).closest?.('[aria-haspopup][aria-expanded="true"]')) close();
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, []);
}

export function menuKeys(ref: React.RefObject<HTMLElement | null>, close: () => void) {
  return (e: KeyboardEvent) => {
    // A disabled button cannot take focus, so arrows skip it instead of stopping on it.
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]:not(:disabled), button[aria-haspopup=menu]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (e.key === 'Escape') {
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      items[(i + (e.key === 'ArrowDown' ? 1 : items.length - 1)) % items.length]?.focus();
    }
  };
}

export interface ChatFolder { id: string; name: string; open: boolean }

export function DeleteConfirm(p: { title: string; onConfirm: () => void; onCancel: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const cancel = useRef(p.onCancel);
  cancel.current = p.onCancel;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-cancel]')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) cancel.current(); };
    const onEsc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cancel.current(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); };
  }, []);
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); cancel.current(); return; }
    if (e.key !== 'Tab') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('button') ?? []);
    const k = items.indexOf(document.activeElement as HTMLElement);
    e.preventDefault();
    items[(k + (e.shiftKey ? items.length - 1 : 1)) % items.length]?.focus();
  };
  return (
    <motion.div
      ref={ref}
      role="alertdialog"
      aria-modal="true"
      onKeyDown={onKey}
      aria-labelledby="delete-chat-label"
      aria-describedby="delete-chat-title"
      variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
      initial="hidden"
      animate="shown"
      exit="exit"
      className="aw-delete-bubble glass"
    >
      <p id="delete-chat-label" className="m-0 text-text-2">Delete this chat forever? It is gone for good and cannot be undone.</p>
      <p id="delete-chat-title" className="aw-delete-bubble__title">{p.title}</p>
      <div className="aw-delete-bubble__actions">
        <button type="button" data-cancel className="nk-btn nk-btn-ghost" onClick={p.onCancel}>Cancel</button>
        <button type="button" className="nk-btn nk-btn-danger" onClick={p.onConfirm}>Delete forever</button>
      </div>
    </motion.div>
  );
}

export function HandoffConfirm(p: { folder: string; onMove: () => void; onCancel: () => void; busy?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const reduce = useReducedMotion();
  const cancel = useRef(p.onCancel);
  cancel.current = p.onCancel;
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[data-cancel]')?.focus();
    const onDown = (e: MouseEvent) => { if (!ref.current?.contains(e.target as Node)) cancel.current(); };
    const onEsc = (e: globalThis.KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); cancel.current(); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onEsc);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onEsc); };
  }, []);
  return (
    <motion.div ref={ref} role="alertdialog" aria-modal="true" aria-labelledby="handoff-label"
      variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
      initial="hidden" animate="shown" exit="exit" className="aw-delete-bubble glass">
      <p id="handoff-label" className="m-0 text-[13px] text-text-2">{p.folder} has no GitHub remote. Move the chat without staging the files?</p>
      <div className="aw-delete-bubble__actions">
        <button type="button" data-cancel className="nk-btn nk-btn-ghost" disabled={p.busy} onClick={p.onCancel}>Cancel</button>
        <button type="button" className="nk-btn nk-btn-danger" disabled={p.busy} onClick={p.onMove}>{p.busy ? 'Moving' : 'Move anyway'}</button>
      </div>
    </motion.div>
  );
}

export function Menu(p: {
  live?: LiveSessionInfo; folders: ChatFolder[]; folderId?: string; archived: boolean; onArchive: (archived: boolean) => void;
  onMove: (folderId: string | null) => void; onClose: (refocus?: boolean) => void; onRename: () => void; onRequestDelete: () => void;
  chatKey: string; last: number; status: string; onTags: () => void; projects?: Array<{ name: string; folder: string }>;
  handoffTargets?: string[]; handoffErr?: string | null; handoffBusy?: boolean; onHandoff?: (to: string) => void;
  onProject: (name: string | null, root: string | null) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  const close = useCallback(() => p.onClose(), [p.onClose]);
  useOutside(ref, () => p.onClose(false));
  // Fixed to the viewport, so the list's scroll box and the Working card never cut off Archive and Delete.
  usePlaced(ref, 0, () => mark.current?.parentElement);
  useEffect(() => {
    const onEsc = (e: globalThis.KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      e.stopPropagation();
      close();
    };
    document.addEventListener('keydown', onEsc);
    return () => document.removeEventListener('keydown', onEsc);
  }, [close]);
  const live = p.live;
  const setProject = (name: string | null, root: string | null) => {
    p.onClose(false);
    p.onProject(name, root);
  };
  const move = (id: string | null) => { p.onClose(false); p.onMove(id); };
  return (
    <>
    <span ref={mark} hidden />
    <BodyPortal>
    <div ref={ref} role="menu" aria-label="Chat actions" onKeyDown={menuKeys(ref, close)} onKeyDownCapture={(e) => { if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && (e.target as Element).matches('button[aria-haspopup=menu]')) { e.stopPropagation(); menuKeys(ref, close)(e); } }} className="cg-glass-sm fixed z-50 overflow-y-auto rounded-[var(--radius-m)] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(false); p.onRename(); }}><Pencil size={14} aria-hidden />Rename</button>
      <MarkMenuItems chatKey={p.chatKey} last={p.last} status={p.status} onClose={(refocus) => p.onClose(refocus)} onTags={p.onTags} />
      <div className="my-1 h-px bg-border" role="separator" />
      {p.folders.filter((f) => f.id !== p.folderId).map((f) => (
        <button key={f.id} type="button" role="menuitem" className={`${itemCls} gap-2`} onClick={() => move(f.id)}>
          <Folder size={14} aria-hidden /> <span className="truncate">Move to {f.name}</span>
        </button>
      ))}
      {p.folderId && <button type="button" role="menuitem" className={itemCls} onClick={() => move(null)}><FolderMinus size={14} aria-hidden />Take out of folder</button>}
      {!!p.projects?.length && (
        <KitMenu
          label="Move to project"
          trigger={<><Folder size={14} aria-hidden />Move to project</>}
          entries={[...p.projects.map((x) => ({ value: x.folder, label: x.name })), { value: '', label: 'Automatic' }]}
          onSelect={(v) => { const x = p.projects?.find((y) => y.folder === v); setProject(x?.name ?? null, x?.folder ?? null); }}
          className="!min-h-[var(--control-h-lg)] !w-full !border-0 !bg-transparent"
        />
      )}
      {!!p.handoffTargets?.length && (
        <>
          <div className="my-1 h-px bg-border" role="separator" />
          {p.handoffTargets.map((h) => (
            <button key={h} type="button" role="menuitem" disabled={p.handoffBusy || !!p.handoffErr} title={p.handoffErr ?? undefined} aria-disabled={p.handoffBusy || !!p.handoffErr} className={`${itemCls} disabled:cursor-not-allowed disabled:opacity-45`} onClick={() => p.onHandoff?.(h)}>
              <ArrowRightLeft size={14} aria-hidden />Continue on {hostLabel(h)}
            </button>
          ))}
        </>
      )}
      <div className="my-1 h-px bg-border" role="separator" />
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(false); p.onArchive(!p.archived); }}>{p.archived ? <ArchiveRestore size={14} aria-hidden /> : <Archive size={14} aria-hidden />}{p.archived ? 'Unarchive' : 'Archive'}</button>
      <div className="my-1 h-px bg-border" role="separator" />
      <button type="button" role="menuitem" className={`${itemCls} text-[var(--stale)]`} onClick={() => { p.onClose(false); p.onRequestDelete(); }}><Trash2 size={14} aria-hidden />Delete</button>
    </div>
    </BodyPortal>
    </>
  );
}

export function ProjectMenu(p: { project: Project; onClose: () => void; onRename: () => void; onRemove?: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const mark = useRef<HTMLSpanElement>(null);
  useOutside(ref, p.onClose);
  usePlaced(ref, 0, () => mark.current?.parentElement, 176);
  return (
    <>
    <span ref={mark} hidden />
    <BodyPortal>
    <div ref={ref} role="menu" aria-label="Project actions" onKeyDown={menuKeys(ref, p.onClose)} className="cg-glass-sm fixed z-50 overflow-y-auto rounded-[var(--radius-m)] p-1">
      <button type="button" role="menuitem" className={itemCls} onClick={() => { p.onClose(); p.onRename(); }}><Pencil size={14} aria-hidden />Rename</button>
      {p.onRemove && (
        <>
          <div className="my-1 h-px bg-border" role="separator" />
          <button type="button" role="menuitem" className={`${itemCls} text-[var(--stale)]`} onClick={() => { p.onClose(); p.onRemove?.(); }}><X size={14} aria-hidden />Remove</button>
        </>
      )}
    </div>
    </BodyPortal>
    </>
  );
}

export function arrowNav(root: React.RefObject<HTMLElement | null>) {
  return (e: KeyboardEvent) => {
    if (e.key === 'Escape' || e.defaultPrevented) return;
    const keys = ['ArrowDown', 'ArrowUp', 'Home', 'End'];
    const navs = Array.from(root.current?.querySelectorAll<HTMLElement>('[data-nav]') ?? []);
    const i = navs.indexOf(e.target as HTMLElement);
    if (i < 0 || !keys.includes(e.key)) return;
    e.preventDefault();
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? navs.length - 1 : i + (e.key === 'ArrowDown' ? 1 : -1);
    navs[next]?.focus();
  };
}

export function Count({ n, tone }: { n: number; tone?: string }) {
  if (!n) return null;
  return <span className="ml-auto text-[length:var(--fs-meta)] tabular-nums" style={{ color: tone ?? 'var(--text-2)' }}>{n}</span>;
}
