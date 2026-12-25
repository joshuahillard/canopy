// Model picker built from the CLIs Canopy finds on each PC (GET /api/engines).
// One tab per engine, recommended models first, the rest under "All models", and which PCs have each one.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, ChevronDown, Search } from 'lucide-react';
import { leafIn, useReducedMotionLive } from './ui/motion';
import { MODELS, engineColor, engineOf, modelInfo } from './models';
import type { Engine } from './models';
import { BrandLogo, logoFor } from './logos';
import { hostLabel } from './machines';
import { readSettingsRaw, type AppSettings } from './Settings';
import { inFolder } from './projects/folder.ts';
import { composing } from './shortcuts';

type PickerEngine = Engine | 'grok';
export interface FoundModel { id: string; label: string; blurb?: string; hosts: string[]; recommended: boolean }
export interface FoundEngine { id: PickerEngine; label: string; color: string; runnable: boolean; versions: Record<string, string>; models: FoundModel[] }
interface EnginesResponse { updated: string | null; refreshing?: boolean; hosts: Record<string, { ok: boolean; error?: string; engines: Record<string, { version: string; models: { id: string; label: string; blurb?: string }[] }> }> }

const META: Record<PickerEngine, { label: string; color: string; runnable: boolean }> = {
  claude: { label: 'Claude', color: engineColor('claude'), runnable: true },
  codex: { label: 'Codex', color: engineColor('codex'), runnable: true },
  cursor: { label: 'Cursor', color: engineColor('cursor'), runnable: true },
  antigravity: { label: 'Gemini', color: engineColor('antigravity'), runnable: true },
  grok: { label: 'Grok', color: 'var(--model-grok, #8b8bf5)', runnable: false },
};
const ORDER: PickerEngine[] = ['claude', 'codex', 'cursor', 'antigravity', 'grok'];

export function mergeEngines(data: EnginesResponse | null): FoundEngine[] {
  const byEngine = new Map<PickerEngine, FoundEngine>();
  for (const [host, info] of Object.entries(data?.hosts ?? {})) {
    for (const [name, eng] of Object.entries(info.engines ?? {})) {
      const id = name as PickerEngine;
      if (!META[id]) continue;
      const e = byEngine.get(id) ?? { id, ...META[id], versions: {}, models: [] };
      e.versions[host] = eng.version;
      for (const m of eng.models) {
        const known = modelInfo(m.id);
        const have = e.models.find((x) => x.id === m.id);
        if (have) { if (!have.hosts.includes(host)) have.hosts.push(host); continue; }
        e.models.push({ id: m.id, label: known?.label ?? m.label, blurb: known?.blurb ?? m.blurb, hosts: [host], recommended: !!known && known.engine === id });
      }
      byEngine.set(id, e);
    }
  }
  // Before the first probe finishes, fall back to the curated list so the picker is never empty.
  if (!byEngine.size) {
    for (const m of MODELS) {
      const e = byEngine.get(m.engine) ?? { id: m.engine, ...META[m.engine], versions: {}, models: [] };
      e.models.push({ id: m.id, label: m.label, blurb: m.blurb, hosts: [], recommended: true });
      byEngine.set(m.engine, e);
    }
  }
  for (const e of byEngine.values()) {
    const rank = (m: FoundModel) => (m.recommended ? MODELS.findIndex((x) => x.id === m.id) : 1000);
    e.models.sort((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  }
  return ORDER.filter((k) => byEngine.has(k)).map((k) => byEngine.get(k)!);
}

type Providers = AppSettings['providers'];
const readProviders = (): Providers => {
  try { return JSON.parse(readSettingsRaw() ?? '{}').providers; } catch { return undefined; }
};

/** Settings > Providers choices for the project whose folder holds cwd, the closest one when folders nest. */
export function projectPrefs(p: Providers, cwd?: string): { hidden?: string[]; model?: Record<string, string> } | undefined {
  const folder = cwd ? Object.keys(p?.projects ?? {}).filter((f) => inFolder(cwd, f)).sort((a, b) => b.length - a.length)[0] : undefined;
  return folder ? p?.projects?.[folder] : undefined;
}

/** Engines hidden from the picker: globally, or in the chat folder's project. */
export const hiddenEngines = (p: Providers, cwd?: string): string[] => [...(p?.hidden ?? []), ...(projectPrefs(p, cwd)?.hidden ?? [])];

/** A model the chat's PC has. Before the first probe no PC lists are known, so every model counts. */
export const onHost = (m: FoundModel, host?: string) => !host || !m.hosts.length || m.hosts.includes(host);

let cache: EnginesResponse | null = null;
export function useEngines(): { engines: FoundEngine[]; data: EnginesResponse | null; refresh: () => Promise<void> } {
  const [data, setData] = useState(cache);
  const load = (init?: RequestInit) => fetch(init ? 'api/engines/refresh' : 'api/engines', init)
    .then((r) => (r.ok ? r.json() : null)).then((d: EnginesResponse | null) => { if (d) { cache = d; setData(d); } }).catch(() => {});
  useEffect(() => { void load(); }, []);
  const engines = useMemo(() => mergeEngines(data), [data]);
  return { engines, data, refresh: () => load({ method: 'POST' }) };
}

export function ModelPicker({ value, onSelect, disabled, host, cwd }: {
  value: string; onSelect: (id: string) => void; disabled?: boolean;
  /** The PC the chat runs on: models only another PC has are shown but cannot be picked. */
  host?: string;
  /** The chat folder, for that project's Settings > Providers choices. */
  cwd?: string;
}) {
  const { engines } = useEngines();
  const reduce = useReducedMotionLive();
  const [open, setOpen] = useState(false);
  const current = engineOf(value);
  // Settings > Providers can hide an engine from the picker; the engine of the current value always stays.
  const hidden = open ? hiddenEngines(readProviders(), cwd) : [];
  const shown = engines.filter((e) => e.id === current || !hidden.includes(e.id));
  const [tab, setTab] = useState<PickerEngine>(current);
  const [query, setQuery] = useState('');
  const [active, setActive] = useState(0);
  const [pos, setPos] = useState<{ left: number; top?: number; bottom?: number; maxHeight: number }>({ left: 0, maxHeight: 420 });
  const btn = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);

  const engine = shown.find((e) => e.id === tab) ?? shown[0];
  const q = query.trim().toLowerCase();
  const models = (engine?.models ?? []).filter((m) => !q || `${m.label} ${m.id}`.toLowerCase().includes(q));
  const rec = models.filter((m) => m.recommended);
  const rest = models.filter((m) => !m.recommended);
  const flat = [...rec, ...rest];
  const label = modelInfo(value)?.label ?? engines.flatMap((e) => e.models).find((m) => m.id === value)?.label ?? (value || 'Default model');

  useLayoutEffect(() => {
    if (!open || !btn.current) return;
    const r = btn.current.getBoundingClientRect();
    const w = Math.min(440, window.innerWidth - 16);
    const left = Math.max(8, Math.min(r.left, window.innerWidth - w - 8));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    if (below < 320 && above > below) setPos({ left, bottom: window.innerHeight - r.top + 6, maxHeight: Math.min(480, above) });
    else setPos({ left, top: r.bottom + 6, maxHeight: Math.min(480, below) });
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!panel.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('mousedown', down);
    requestAnimationFrame(() => search.current?.focus());
    return () => document.removeEventListener('mousedown', down);
  }, [open]);

  useEffect(() => { setActive(Math.max(0, flat.findIndex((m) => m.id === value))); }, [tab, query, open]);

  const close = () => { setOpen(false); setQuery(''); btn.current?.focus(); };
  const pick = (m: FoundModel) => {
    if (!engine?.runnable || !onHost(m, host)) return;
    onSelect(m.id);
    close();
  };
  const onKey = (e: KeyboardEvent) => {
    if (e.key === 'Escape' && !composing(e.nativeEvent)) { e.preventDefault(); e.stopPropagation(); close(); }
    else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => (flat.length ? (i + (e.key === 'ArrowDown' ? 1 : flat.length - 1)) % flat.length : 0));
    } else if ((e.key === 'ArrowLeft' || e.key === 'ArrowRight') && (e.ctrlKey || !query)) {
      e.preventDefault();
      const i = shown.findIndex((x) => x.id === engine?.id);
      const next = shown[(i + (e.key === 'ArrowRight' ? 1 : shown.length - 1)) % shown.length];
      if (next) setTab(next.id);
    } else if (e.key === 'Enter' && flat[active] && !composing(e.nativeEvent) && !(e.target as Element).closest('[role=tab]')) { e.preventDefault(); pick(flat[active]); }
  };

  const row = (m: FoundModel) => {
    const i = flat.indexOf(m);
    const selected = m.id === value;
    const usable = !!engine?.runnable && onHost(m, host);
    return (
      <button
        key={m.id}
        type="button"
        role="option"
        aria-selected={selected}
        aria-disabled={!usable}
        title={usable || !host ? m.label : `${m.label} is not on ${hostLabel(host)}`}
        onMouseEnter={() => setActive(i)}
        onClick={() => pick(m)}
        className={`flex w-full items-start gap-3 rounded-[var(--radius-s)] px-3 py-2 text-left ${i === active ? 'bg-hover' : ''} ${usable ? '' : 'cursor-default opacity-60'}`}
      >
        <BrandLogo kind={logoFor(m.id, engine?.id)} size={14} className="mt-0.5" />
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[length:var(--fs-body)] font-medium text-text">{m.label}</span>
          {m.blurb && <span className="block truncate text-[length:var(--fs-meta)] text-text-3">{m.blurb}</span>}
        </span>
        {m.hosts.length > 0 && m.hosts.length < 2 && <span className="mt-0.5 shrink-0 rounded-full border border-border px-1.5 text-[length:var(--fs-meta)] text-text-3">{hostLabel(m.hosts[0])} only</span>}
        {selected && <Check size={16} className="mt-0.5 shrink-0 text-[var(--accent-text)]" aria-label="Selected" />}
      </button>
    );
  };

  return (
    <>
      <button
        ref={btn}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={`Model: ${label}`}
        title={label}
        onClick={() => { setTab(current); setOpen((o) => !o); }}
        className="inline-flex h-[var(--control-h-lg)] min-w-0 shrink items-center gap-1.5 rounded-[var(--radius-s)] border border-border bg-raised px-2.5 text-[length:var(--fs-body)] text-text transition-colors hover:bg-hover focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)] disabled:opacity-50"
      >
        <BrandLogo kind={logoFor(value)} size={16} className="shrink-0" />
        <span className="aw-pick-label truncate">{label}</span>
        <ChevronDown size={16} className="shrink-0 text-text-3" aria-hidden />
      </button>
      {createPortal(
        <AnimatePresence>
          {open && (
            <motion.div
              ref={panel}
              role="dialog"
              aria-label="Choose a model"
              onKeyDown={onKey}
              variants={reduce ? { hidden: { opacity: 0 }, shown: { opacity: 1 }, exit: { opacity: 0 } } : leafIn}
              initial="hidden"
              animate="shown"
              exit="exit"
              className="glass flex flex-col overflow-hidden rounded-[var(--radius-m)]"
              style={{ position: 'fixed', left: pos.left, top: pos.top, bottom: pos.bottom, width: 440, maxWidth: 'calc(100vw - 16px)', maxHeight: pos.maxHeight, zIndex: 1000 }}
            >
              <div role="tablist" aria-label="Engines" className="flex gap-1 border-b border-border p-2">
                {shown.map((e) => (
                  <button
                    key={e.id}
                    type="button"
                    role="tab"
                    aria-selected={e.id === engine?.id}
                    onClick={() => setTab(e.id)}
                    className={`flex flex-1 items-center justify-center gap-1.5 rounded-[var(--radius-s)] px-2 py-1.5 text-[length:var(--fs-body)] ${e.id === engine?.id ? 'bg-hover text-text' : 'text-text-2 hover:text-text'}`}
                  >
                    <BrandLogo kind={e.id === 'codex' ? 'codex' : logoFor(null, e.id)} size={12} />
                    {e.label}
                    <span className="text-[length:var(--fs-meta)] text-text-3 tabular-nums">{e.models.length}</span>
                  </button>
                ))}
              </div>
              <label className="mx-2 mt-2 flex h-8 items-center gap-2 rounded-[var(--radius-s)] border border-border px-2 text-text-3">
                <Search size={14} aria-hidden />
                <input
                  ref={search}
                  aria-label="Search models"
                  placeholder={`Search ${engine?.label ?? ''} models`}
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  className="min-w-0 flex-1 bg-transparent text-[length:var(--fs-body)] text-text outline-none placeholder:text-text-3"
                />
              </label>
              {engine && !engine.runnable && (
                <p className="mx-3 mt-2 text-[length:var(--fs-meta)] text-text-3">Canopy can list Grok Build models but cannot run chats on them yet.</p>
              )}
              <div role="listbox" aria-label={`${engine?.label ?? ''} models`} className="min-h-0 flex-1 overflow-y-auto p-2">
                {rec.length > 0 && <div className="px-3 pb-1 pt-1 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-3">Recommended</div>}
                {rec.map(row)}
                {rest.length > 0 && <div className="px-3 pb-1 pt-3 text-[length:var(--fs-meta)] font-medium uppercase tracking-wide text-text-3">All models</div>}
                {rest.map(row)}
                {!flat.length && <p className="px-3 py-4 text-[length:var(--fs-body)] text-text-3">No models match.</p>}
              </div>
              {engine && Object.keys(engine.versions).length > 0 && (
                <div className="border-t border-border px-3 py-2 text-[length:var(--fs-meta)] text-text-3">
                  {Object.entries(engine.versions).map(([h, v]) => `${hostLabel(h)}: ${v}`).join('   ')}
                </div>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </>
  );
}
