import { Plus, Search } from 'lucide-react';
import { MODELS } from '../models';
import { Switch } from '../settings/ui';
import { TriggerMark } from './TemplateGallery';
import { formatRunAt, triggerLabel, type Automation } from './model';

function firstLabel(a: Automation): string {
  const t = a.triggers;
  if (!t.length) return 'No trigger';
  return t.length > 1 ? `${triggerLabel(t[0])} +${t.length - 1}` : triggerLabel(t[0]);
}

export function AutomationList({ automations, loading, query, onQuery, activeId, projectName, onSelect, onToggle, onNew, onAllRuns, allRunsActive }: {
  automations: Automation[]; loading: boolean; query: string; onQuery: (q: string) => void; activeId: string | null;
  projectName: (cwd: string) => string; onSelect: (id: string) => void; onToggle: (a: Automation, on: boolean) => void;
  onNew: () => void; onAllRuns: () => void; allRunsActive: boolean;
}) {
  return (
    <aside className="flex w-[280px] shrink-0 flex-col border-r border-border" aria-label="Automations">
      <div className="flex h-9 shrink-0 items-center gap-1 border-b border-border px-2">
        <label className="relative flex h-7 min-w-0 flex-1 items-center">
          <Search size={12} aria-hidden className="pointer-events-none absolute left-2 text-text-2" />
          <span className="sr-only">Filter automations</span>
          <input value={query} onChange={(e) => onQuery(e.target.value)} placeholder="Filter automations" spellCheck={false} autoComplete="off"
            className="h-7 w-full rounded-[var(--radius-s)] bg-transparent pl-7 pr-2 text-[length:var(--fs-meta)] text-text outline-none placeholder:text-text-2" />
        </label>
        <button type="button" title="New automation" aria-label="New automation" onClick={onNew}
          className="grid size-6 shrink-0 place-items-center rounded-[var(--radius-s)] text-text-2 hover:bg-hover hover:text-text">
          <Plus size={14} strokeWidth={1.75} aria-hidden />
        </button>
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-none p-1.5">
        {loading ? <p className="px-3 py-8 text-center text-[length:var(--fs-meta)] text-text-2">Loading</p>
          : automations.length ? (
            <ul className="space-y-0.5">
              {automations.map((a) => {
                const active = a.id === activeId;
                const model = MODELS.find((m) => m.id === a.model)?.label ?? 'Default model';
                return (
                  <li key={a.id} className={`relative rounded-[var(--radius-s)] ${active ? 'bg-[var(--raised)]' : 'hover:bg-hover'}`}>
                    <button type="button" aria-current={active ? 'true' : undefined} aria-label={`Open ${a.name}`} onClick={() => onSelect(a.id)}
                      className="block w-full rounded-[var(--radius-s)] px-2.5 py-2 text-left">
                      <span className="flex min-w-0 items-center gap-1.5 pr-10 text-[length:var(--fs-quiet)] text-text-2">
                        <TriggerMark kind={a.triggers[0]?.kind ?? 'time'} />
                        <span className="min-w-0 truncate">{firstLabel(a)}</span>
                      </span>
                      <span className="mt-1 block truncate text-[length:var(--fs-row-title)] font-semibold text-text">{a.name}</span>
                      <span className="mt-1 flex min-w-0 items-center gap-1.5 text-[length:var(--fs-quiet)] text-text-2">
                        <span className="min-w-0 truncate">{projectName(a.cwd)}</span>
                        {a.lastRun && <><span aria-hidden>·</span><span className="shrink-0">{formatRunAt(a.lastRun.startedAt)}</span></>}
                        <span title={model} className="ml-auto min-w-0 max-w-28 truncate">{model}</span>
                      </span>
                    </button>
                    <span className="absolute right-2.5 top-2 flex">
                      <Switch on={a.enabled} label={`${a.enabled ? 'Pause' : 'Enable'} ${a.name}`} onChange={(v) => onToggle(a, v)} />
                    </span>
                  </li>
                );
              })}
            </ul>
          ) : <p className="px-3 py-8 text-center text-[length:var(--fs-meta)] text-text-2">{query.trim() ? 'No matching automations' : 'No automations yet'}</p>}
      </div>
      <button type="button" onClick={onAllRuns} aria-pressed={allRunsActive}
        className={`h-9 shrink-0 border-t border-border px-3 text-left text-[length:var(--fs-meta)] hover:bg-hover ${allRunsActive ? 'text-text' : 'text-text-2'}`}>
        All runs
      </button>
    </aside>
  );
}
