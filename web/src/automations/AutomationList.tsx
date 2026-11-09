import { Cloud, List, Plus, Search } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { Switch } from '../settings/ui';
import { MODELS } from '../models';
import { TriggerMark } from './TemplateGallery';
import { formatRunAt, triggerLabel, type Automation } from './model';

interface AutomationListProps {
  automations: Automation[];
  loading: boolean;
  query: string;
  onQuery: (q: string) => void;
  activeId: string | null;
  projectName: (cwd: string) => string;
  onSelect: (id: string) => void;
  onToggle: (a: Automation, on: boolean) => void;
  onNew: () => void;
  onAllRuns: () => void;
  allRunsActive: boolean;
  onAgents: () => void;
  agentsActive: boolean;
  agentName: (id: string) => string;
}

export function AutomationList(p: AutomationListProps) {
  const modelLine = (a: Automation) => (a.agent ? `${p.agentName(a.agent)} · cloud agent` : (MODELS.find((m) => m.id === a.model)?.label ?? 'Default model'));
  return (
    <aside aria-label="Automations" className="glass flex w-70 shrink-0 flex-col rounded-[var(--r-card)] border border-border">
      <div className="flex items-center gap-2 p-2">
        <label className="relative min-w-0 flex-1">
          <span className="sr-only">Filter automations</span>
          <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-3" />
          <input className="st-input w-full !pl-8" aria-label="Filter automations" placeholder="Filter automations" spellCheck={false} autoComplete="off" value={p.query} onChange={(e) => p.onQuery(e.target.value)} />
        </label>
        <IconButton icon={Plus} label="New automation" onClick={p.onNew} />
      </div>
      <div className="min-h-0 flex-1 overflow-y-auto px-2">
        {p.loading && <p className="py-6 text-center text-[length:var(--fs-meta)] text-text-3">Loading...</p>}
        {!p.loading && p.automations.length === 0 && (
          <p className="py-6 text-center text-[length:var(--fs-meta)] text-text-3">{p.query ? 'Nothing matches that filter.' : 'No automations yet.'}</p>
        )}
        {p.automations.map((a) => {
          const first = a.triggers[0];
          const when = first ? `${triggerLabel(first)}${a.triggers.length > 1 ? ` +${a.triggers.length - 1}` : ''}` : 'No trigger';
          const active = a.id === p.activeId;
          return (
            <div key={a.id} className="relative">
              <button type="button" aria-label={`Open ${a.name}`} aria-current={active || undefined} onClick={() => p.onSelect(a.id)}
                className={`mb-1 flex w-full flex-col gap-0.5 rounded-[var(--r-control)] px-3 py-2 pr-14 text-left ${active ? 'bg-raised' : 'hover:bg-hover'}`}>
                <span className="flex items-center gap-1.5 text-[length:var(--fs-meta)] text-text-2">
                  <TriggerMark kind={first?.kind ?? 'time'} /><span className="truncate">{when}</span>
                </span>
                <span className="truncate text-[length:var(--fs-body)] font-semibold text-text">{a.name}</span>
                <span className="flex items-center gap-1.5 text-[length:var(--fs-meta)] text-text-2">
                  <span className="flex max-w-[50%] shrink-0"><span className="truncate">{p.projectName(a.cwd)}</span>{a.lastRun && <span className="shrink-0 whitespace-nowrap">&nbsp;· {formatRunAt(a.lastRun.startedAt)}</span>}</span>
                  <span className="min-w-0 flex-1 truncate text-right">{modelLine(a)}</span>
                </span>
              </button>
              <div className="absolute right-3 top-2.5">
                <Switch on={a.enabled} label={a.enabled ? `Pause ${a.name}` : `Enable ${a.name}`} onChange={(on) => p.onToggle(a, on)} />
              </div>
            </div>
          );
        })}
      </div>
      <div className="flex flex-col gap-1 border-t border-border p-2">
        <Button variant="ghost" icon={List} className="justify-start" aria-pressed={p.allRunsActive} onClick={p.onAllRuns}>All runs</Button>
        <Button variant="ghost" icon={Cloud} className="justify-start" aria-pressed={p.agentsActive} onClick={p.onAgents}>Cloud agents</Button>
      </div>
    </aside>
  );
}
