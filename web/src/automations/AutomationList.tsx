import { List, Plus, Search } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { Switch } from '../settings/ui';
import { TriggerMark } from './TemplateGallery';
import { formatRunAt, nextLine, statusWord, whatItDoes, type Automation } from './model';

export interface SeasonGroup { id: string | null; name: string; items: Automation[] }

interface AutomationListProps {
  groups: SeasonGroup[];
  canopyName: (a: Automation) => string | null;
  loading: boolean;
  query: string;
  onQuery: (q: string) => void;
  activeId: string | null;
  onSelect: (id: string) => void;
  onToggle: (a: Automation, on: boolean) => void;
  onNew: () => void;
  onAllRuns: () => void;
  allRunsActive: boolean;
}

export function AutomationList(p: AutomationListProps) {
  const empty = p.groups.every((g) => g.items.length === 0);
  return (
    <aside aria-label="Seasons" className="glass flex w-80 shrink-0 flex-col rounded-[var(--r-card)] border border-border">
      <div className="flex items-center gap-2 p-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Filter seasons</span>
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-3" />
          <input className="st-input w-full !pl-8" aria-label="Filter seasons" placeholder="Filter seasons" spellCheck={false} autoComplete="off" value={p.query} onChange={(e) => p.onQuery(e.target.value)} />
        </label>
        <IconButton icon={Plus} label="New season" onClick={p.onNew} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {p.loading && <p className="py-6 text-center text-[length:var(--fs-meta)] text-text-2">Loading...</p>}
        {!p.loading && empty && (
          <p className="py-6 text-center text-[length:var(--fs-meta)] text-text-2">{p.query ? 'Nothing matches that filter.' : 'No seasons yet.'}</p>
        )}
        {p.groups.filter((g) => g.items.length > 0).map((g) => (
          <section key={g.id ?? 'none'} aria-label={g.name}>
            <h2 className="px-3 pb-1 pt-3 text-[length:var(--fs-meta)] font-medium text-text-2">{g.name} <span className="tabular-nums">{g.items.length}</span></h2>
            {g.items.map((a) => {
              const active = a.id === p.activeId;
              const status = statusWord(a.lastRun);
              const owner = p.canopyName(a);
              return (
                <div key={a.id} className="relative">
                  <button type="button" aria-label={`Open ${a.name}`} aria-current={active || undefined} onClick={() => p.onSelect(a.id)}
                    className={`mb-1 flex w-full flex-col gap-1 rounded-[var(--r-control)] px-3 py-2 pr-14 text-left ${active ? 'bg-raised' : 'hover:bg-hover'}`}>
                    <span className="flex items-center gap-1.5 text-[length:var(--fs-body)] text-text">
                      <span className="au-dot" data-tone={status.tone} aria-hidden />
                      <span className="min-w-0 break-words font-semibold">{a.name}</span>
                    </span>
                    <span className="text-[length:var(--fs-meta)] text-text-2">
                      <span className="text-text">{status.word}</span>{a.lastRun && <> · {formatRunAt(a.lastRun.startedAt)}</>}
                    </span>
                    <span className="break-words text-[length:var(--fs-meta)] text-text">{whatItDoes(a)}</span>
                    <span className="flex items-start gap-1.5 text-[length:var(--fs-meta)] text-text-2">
                      <TriggerMark kind={a.triggers[0]?.kind ?? 'time'} />
                      <span className="min-w-0 break-words">{nextLine(a)}{owner ? ` · ${owner}` : ''}</span>
                    </span>
                  </button>
                  <div className="absolute right-3 top-2.5">
                    <Switch on={a.enabled} label={a.enabled ? `Pause ${a.name}` : `Enable ${a.name}`} onChange={(on) => p.onToggle(a, on)} />
                  </div>
                </div>
              );
            })}
          </section>
        ))}
      </div>
      <div className="flex flex-col gap-1 border-t border-border p-2">
        <Button variant="ghost" icon={List} className="justify-start" aria-pressed={p.allRunsActive} onClick={p.onAllRuns}>All runs</Button>
      </div>
    </aside>
  );
}
