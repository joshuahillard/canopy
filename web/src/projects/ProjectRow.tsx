import { Shimmer } from '../ui/Shimmer';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { Archive, ChevronDown, ChevronRight, Code2, FolderOpen, Globe, MessageSquarePlus, MoreHorizontal, Pencil, Pin, PinOff, Plus, Trash2 } from 'lucide-react';
import { BodyPortal, IconButton } from '../ui';
import { colorOf, logoUrl, openInEditor, patchProject, reveal, SWATCHES, uploadLogo } from './projects';
import type { ServerProject } from './projects';
import { hostLabel, hostNames, localHost } from '../machines';
import { FolderPickButton } from '../FolderBrowser';
import { DUCK_YELLOW, DuckArt } from '../mascot/Duck';

const itemCls = 'aw-proj-item flex h-[var(--control-h-lg)] w-full items-center gap-2 rounded-[var(--radius-s)] px-2 text-left text-[length:var(--fs-body)] text-text hover:bg-hover';
const cwdOf = (p: ServerProject) => p.folders?.[p.host] ?? p.folder;
const baseName = (p: string | null) => (p ? p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p : 'No folder');

export function ProjectIcon({ project, busy = false }: { project: ServerProject; busy?: boolean }) {
  return (
    <span className="aw-proj-icon" aria-hidden>
      {project.logo ? <img src={logoUrl(project)} alt="" /> : <DuckArt className="duck-icon" color={colorOf(project.color) ?? DUCK_YELLOW} swatch={project.color} waddle={busy} />}
    </span>
  );
}

/** Pins a popover to the viewport under its anchor (default: its parent), or above it when there is more room. Clamped 8px inside the viewport; it scrolls inside when short. */
export function usePlaced(ref: React.RefObject<HTMLElement | null>, inset = 0, anchor?: () => Element | null | undefined, width?: number, beside = false) {
  useLayoutEffect(() => {
    // Placed again when the column scrolls or the window resizes, so a portaled popover follows its anchor.
    const place = () => {
      const el = ref.current;
      const a = (anchor ? anchor() : el?.parentElement)?.getBoundingClientRect();
      if (!el || !a) return;
      // The Working card sits at the foot of the column; a popover that opens downward stops above it instead of covering it.
      const card = document.querySelector('[aria-label="Chats working"], [aria-label="Needs you and working"]')?.getBoundingClientRect();
      const floor = card && card.width && card.top > a.bottom ? card.top : innerHeight;
      const below = floor - a.bottom - 12, above = a.top - 12;
      const up = below < 280 && above > below;
      const limit = up ? above : below;
      const w = Math.min(beside ? parseFloat(getComputedStyle(el).getPropertyValue('--rail-pop-w')) : width ?? a.width - inset * 2, innerWidth - 16);
      const left = beside ? a.right + 4 : width ? a.right - w - 4 : a.left + inset;
      el.style.left = `${Math.max(8, Math.min(left, innerWidth - w - 8))}px`;
      el.style.width = `${w}px`;
      el.style.maxHeight = `${Math.max(96, limit)}px`;
      // Beside the rail the popover lines up with its anchor instead of clearing it.
      if (up) { el.style.top = ''; el.style.bottom = `${innerHeight - (beside ? a.bottom : a.top - 4)}px`; } else { el.style.bottom = ''; el.style.top = `${beside ? a.top : a.bottom + 4}px`; }
    };
    place();
    addEventListener('scroll', place, true);
    addEventListener('resize', place);
    return () => { removeEventListener('scroll', place, true); removeEventListener('resize', place); };
  }, []);
}

function ProjectMenu({ project, editor, anchor, onClose, beside = false }: { project: ServerProject; editor: string | null; anchor: () => Element | null; onClose: () => void; beside?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  usePlaced(ref, 0, anchor, undefined, beside);
  const [name, setName] = useState(project.name);
  const [confirming, setConfirming] = useState(false);
  const [editing, setEditing] = useState(false);
  const cwd = cwdOf(project);
  const [error, setError] = useState('');
  const run = (job: Promise<void>, close = false) => job.then(() => { if (close) onClose(); }, (e: Error) => setError(e.message));

  useEffect(() => {
    ref.current?.querySelector<HTMLElement>('[role=menuitem]')?.focus();
    const down = (e: MouseEvent) => {
      const t = e.target as Node;
      const ownMore = anchor()?.querySelector('.aw-proj-more');
      if (!ref.current?.contains(t) && !ownMore?.contains(t) && !(e.target as Element).closest?.(OPEN_TRIGGER) && !(e.target as Element).closest?.('.nk-scrim')) onClose();
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [anchor]);

  const commitName = () => {
    const next = name.trim();
    if (next && next !== project.name) void run(patchProject(project.id, { name: next }));
    else setName(project.name);
  };
  const keys = (e: KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); return; }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    const items = Array.from(ref.current?.querySelectorAll<HTMLElement>('[role=menuitem]') ?? []);
    const i = items.indexOf(document.activeElement as HTMLElement);
    if (i < 0 && e.key === 'ArrowUp') return;
    e.preventDefault();
    items[(i + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
  };
  const remoteTip = 'Only available for projects on this PC';
  const local = project.isLocal;
  const disabled = (on: boolean, job: () => void) => (e: { preventDefault: () => void }) => { if (!on) { e.preventDefault(); return; } job(); };
  const folderFor = (host: string) => project.folders?.[host] ?? (host === project.host ? project.folder ?? '' : '');
  const [folders, setFolders] = useState(() => Object.fromEntries(hostNames().map((h) => [h, folderFor(h)])));
  useEffect(() => {
    setFolders(Object.fromEntries(hostNames().map((h) => [h, folderFor(h)])));
  }, [project.folder, project.folders, project.host]);
  const commitFolder = (host: string, picked?: string) => {
    const val = (picked ?? folders[host])?.trim() ?? '';
    const prev = folderFor(host);
    if (val === prev.trim()) return;
    const next = { ...(project.folders ?? {}), ...Object.fromEntries(hostNames().map((h) => [h, (h === host ? val : folders[h]?.trim() ?? folderFor(h)).trim() || null])) };
    if (host === project.host) void run(patchProject(project.id, { folder: val || null, folders: next }));
    else void run(patchProject(project.id, { folders: next }));
  };

  return (
    <BodyPortal>
    <div ref={ref} role="dialog" aria-label="Project settings" onKeyDown={keys} className="glass aw-proj-menu">
      <div role="menu" aria-label="Project actions" className="flex flex-col">
        <button type="button" role="menuitem" aria-disabled={!cwd} title={cwd ? undefined : 'No folder set'} className={itemCls} onClick={disabled(!!cwd, () => { window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd } })); onClose(); })}><MessageSquarePlus size={14} aria-hidden />New chat here</button>
        <button type="button" role="menuitem" aria-disabled={!local || !editor} title={!local ? remoteTip : editor ? undefined : 'VS Code or Cursor is not installed'} className={itemCls} onClick={disabled(local && !!editor, () => void run(openInEditor(project.id), true))}><Code2 size={14} aria-hidden />Open in editor</button>
        <button type="button" role="menuitem" aria-disabled={!local} title={local ? undefined : remoteTip} className={itemCls} onClick={disabled(local, () => void run(reveal(project.id), true))}><FolderOpen size={14} aria-hidden />Reveal in folder</button>
        <button type="button" role="menuitem" className={itemCls} onClick={() => void run(patchProject(project.id, { pinned: !project.pinned }), true)}>{project.pinned ? <PinOff size={14} aria-hidden /> : <Pin size={14} aria-hidden />}{project.pinned ? 'Unpin project' : 'Pin project'}</button>
        <button type="button" role="menuitem" aria-expanded={editing} className={itemCls} onClick={() => setEditing((o) => !o)}><Pencil size={14} aria-hidden />Edit project<ChevronDown size={14} aria-hidden className={`ml-auto transition-transform ${editing ? 'rotate-180' : ''}`} /></button>
        {editing && <div className="flex flex-col gap-2 px-2 py-2">
          <input type="text" aria-label="Project name" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} onBlur={commitName} onKeyDown={(e) => { if (e.key === 'Enter') { commitName(); onClose(); } }} />
      <div className="aw-proj-sec">
        Project logo
        <small>Optional, replaces folder icon</small>
        <div className="aw-proj-actions mt-1">
          <button type="button" className="aw-proj-small" onClick={() => fileRef.current?.click()}>{project.logo ? 'Replace logo' : 'Upload logo'}</button>
          {project.logo && <button type="button" className="aw-proj-small" onClick={() => void run(patchProject(project.id, { logo: null }))}>Remove logo</button>}
          <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/webp" aria-label="Upload project logo" className="sr-only" tabIndex={-1}
            onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(uploadLogo(project.id, f)); }} />
        </div>
      </div>
      <div className="aw-proj-sec">
        <div role="radiogroup" aria-label="Project color" className="aw-proj-swatches">
          {SWATCHES.map((s) => (
            <button key={s.id} type="button" role="radio" aria-checked={project.color === s.id} aria-label={s.label} title={s.label} className="aw-proj-swatch" style={{ background: s.hex }}
              onClick={() => void run(patchProject(project.id, { color: project.color === s.id ? null : s.id }))} />
          ))}
          <span className="aw-proj-swatch aw-proj-custom" title="Custom color">
            <input type="color" aria-label="Custom color" value={/^#[0-9a-f]{6}$/i.test(project.color ?? '') ? project.color! : '#5b9be6'} onChange={(e) => void run(patchProject(project.id, { color: e.target.value }))} />
          </span>
        </div>
      </div>
      <div className="aw-proj-sec">
        Folders on your machines
        <small>Where this project lives on each PC</small>
        {hostNames().map((h) => (
          <label key={h} className="mt-1 block text-[12px] text-text-2">
            {hostLabel(h)}
            <span className="mt-0.5 flex items-center gap-1">
            <input type="text" spellCheck={false} className="w-full rounded border border-border bg-[var(--bg)] px-2 py-1 text-[13px] text-text"
              value={folders[h] ?? ''} placeholder={h === project.host ? 'Project folder on this PC' : `Folder on ${hostLabel(h)}`}
              onChange={(e) => setFolders((m) => ({ ...m, [h]: e.target.value }))} onBlur={() => commitFolder(h)}
              onKeyDown={(e) => { if (e.key === 'Enter') { commitFolder(h); onClose(); } }} />
            {h === localHost() && <FolderPickButton start={folders[h] ?? ''} onChoose={(p) => { setFolders((m) => ({ ...m, [h]: p })); commitFolder(h, p); }} />}
            </span>
          </label>
        ))}
      </div>
        </div>}
        <div className="my-1 h-px bg-border" role="separator" />
        <button type="button" role="menuitem" className={itemCls} onClick={() => void run(patchProject(project.id, { archived: true }), true)}><Archive size={14} aria-hidden />Archive</button>
        {confirming ? (
          <div className="px-2 py-1 text-[length:var(--fs-meta)] text-text-2">
            Remove this project from the list? Files are not touched.
            <div className="aw-proj-actions mt-1">
              <button type="button" className="aw-proj-small" style={{ color: 'var(--stale)' }} onClick={() => void run(patchProject(project.id, { deleted: true }), true)}>Remove project</button>
              <button type="button" className="aw-proj-small" onClick={() => setConfirming(false)}>Cancel</button>
            </div>
          </div>
        ) : (
          <button type="button" role="menuitem" className={`${itemCls} text-[var(--stale)]`} onClick={() => setConfirming(true)}><Trash2 size={14} aria-hidden />Delete</button>
        )}
      </div>
      {error && <div role="alert" className="text-[12px]" style={{ color: 'var(--stale)' }}>{error}</div>}
    </div>
    </BodyPortal>
  );
}

/** The trigger of an open dialog: a press on it is the toggle's own click, not an outside click. */
export const OPEN_TRIGGER = '[aria-haspopup="dialog"][aria-expanded="true"]';

/** One machine project row: icon, name, folder, globe for a remote PC, chat count, and the settings menu. */
export function ProjectRow(p: {
  project: ServerProject; selected: boolean; compact: boolean; online: boolean; editor: string | null; fallbackColor: string;
  count: number; busy: number; className: string; onSelect: () => void;
  /** In the project tree: whether its chats show, and the chevron that folds them. */
  expanded?: boolean; onToggle?: () => void;
  /** The nav is folded and inert; the portaled settings menu closes with it. */
  folded?: boolean;
}) {
  const [open, setOpen] = useState(false);
  useEffect(() => { if (p.folded) setOpen(false); }, [p.folded]);
  const rowRef = useRef<HTMLDivElement>(null);
  const x = p.project;
  const close = () => { setOpen(false); rowRef.current?.querySelector<HTMLElement>('[aria-haspopup="dialog"]')?.focus(); };
  return (
    <div ref={rowRef} className="aw-proj group relative" onContextMenu={(e) => { e.preventDefault(); setOpen(true); }}>
      <button type="button" data-nav aria-pressed={p.selected} title={x.folder ? `${x.name}: ${x.folder}` : x.name} onClick={p.onSelect}
        className={`aw-proj-btn${p.onToggle ? ' has-chev' : ''} ${p.className} ${p.selected ? 'bg-[var(--raised)] text-text shadow-[inset_0_0_0_1px_var(--border)]' : 'text-text-2'}${p.compact ? ' aw-nav-icon' : ''}`}>
        <ProjectIcon project={x} busy={p.busy > 0} />
        {!p.compact && (
          <>
            <span className="min-w-0 flex-1">
              <span className="block truncate">{p.busy > 0 ? <Shimmer text={x.name}>{x.name}</Shimmer> : x.name}</span>
              <span className="aw-proj-folder">{baseName(x.folder)}</span>
            </span>
            <span className="aw-proj-meta flex shrink-0 items-center gap-2">
              {!x.isLocal && (
                <span className="aw-proj-globe" data-online={p.online} title={p.online ? 'Connected' : 'Not connected'}>
                  <Globe size={14} aria-hidden />
                  <i aria-hidden />
                  <span className="sr-only">{p.online ? 'Connected' : 'Not connected'}</span>
                </span>
              )}
              {x.pinned && <Pin size={12} aria-label="Pinned" className="text-text-3" />}
              {p.count > 0 && <span className="text-[length:var(--fs-meta)] tabular-nums text-text-2">{p.count}</span>}
            </span>
          </>
        )}
      </button>
      {p.onToggle && !p.compact && (
        <IconButton icon={ChevronRight} label={`${p.expanded ? 'Collapse' : 'Expand'} ${x.name}`} className="aw-proj-chev" aria-expanded={p.expanded} onClick={p.onToggle} />
      )}
      {!p.compact && cwdOf(x) && (
        <IconButton icon={Plus} label={`New chat in ${x.name}`} className="aw-proj-new aw-proj-add" onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd: cwdOf(x) } }))} />
      )}
      {!p.compact && (
        <IconButton icon={MoreHorizontal} label={`Project settings for ${x.name}`} className="aw-proj-more" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} />
      )}
      {p.compact && p.selected && (
        <div className="flex justify-center">
          <IconButton icon={MoreHorizontal} label={`Project settings for ${x.name}`} aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen((o) => !o)} />
        </div>
      )}
      {open && <ProjectMenu project={x} editor={p.editor} anchor={() => rowRef.current} onClose={close} beside={p.compact} />}
    </div>
  );
}
