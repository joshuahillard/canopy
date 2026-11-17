import { useEffect, useRef, useState } from 'react';
import { ChevronRight, CircleDot, Clock, GitBranch, Github, Plus, Search, X } from 'lucide-react';
import { Button, IconButton, Menu } from '../ui';
import { useConnectors } from '../connectors/api';
import {
  DAYS, MAX_TRIGGERS, newTrigger, triggerEvents, triggerKinds,
  type AutomationTrigger, type ScheduleKind, type TriggerKind,
} from './model';

export function TriggerMark({ kind, size = 14, className = '' }: { kind: TriggerKind; size?: number; className?: string }) {
  const Icon = kind === 'time' ? Clock : kind === 'github' ? Github : kind === 'linear' ? CircleDot : GitBranch;
  return <Icon size={size} aria-hidden className={`shrink-0 text-text-2 ${className}`} />;
}

/** The server's current GMT offset, such as "GMT-5". Schedules follow the server clock. */
function zoneLabel(zone?: string, at = new Date()): string {
  if (zone) {
    try {
      const part = new Intl.DateTimeFormat('en-US', { timeZone: zone, timeZoneName: 'shortOffset' }).formatToParts(at).find((p) => p.type === 'timeZoneName');
      if (part) return part.value;
    } catch { /* unknown zone name */ }
  }
  const off = -at.getTimezoneOffset();
  const abs = Math.abs(off);
  return `GMT${off < 0 ? '-' : '+'}${Math.floor(abs / 60)}${abs % 60 ? `:${String(abs % 60).padStart(2, '0')}` : ''}`;
}

const SCHEDULE_PICKS: { id: ScheduleKind; label: string }[] = [
  { id: 'hourly', label: 'Hourly' }, { id: 'daily', label: 'Daily' }, { id: 'weekdays', label: 'Weekdays' }, { id: 'weekly', label: 'Weekly' },
];
const LEAD: Record<ScheduleKind, string> = { hourly: 'Every hour at', daily: 'Every day at', weekdays: 'Every weekday at', weekly: 'Every week on' };
const minuteItem = (m: number) => ({ value: String(m), label: `:${String(m).padStart(2, '0')}` });
const MINUTES = [0, 15, 30, 45].map(minuteItem);
const HALF_HOURS = Array.from({ length: 48 }, (_, i) => `${String(Math.floor(i / 2)).padStart(2, '0')}:${i % 2 ? '30' : '00'}`);
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

function TimeSentence({ t, zone, set }: { t: AutomationTrigger; zone?: string; set: (p: Partial<AutomationTrigger>) => void }) {
  const times = HALF_HOURS.includes(t.time) ? HALF_HOURS : [t.time, ...HALF_HOURS];
  const minutes = MINUTES.some((m) => Number(m.value) === t.minute) ? MINUTES : [minuteItem(t.minute), ...MINUTES];
  return (
    <>
      <span>{LEAD[t.scheduleKind]}</span>
      {t.scheduleKind === 'weekly' && <>
        <Menu label="Day" width={180} trigger={DAYS[t.dayOfWeek] ?? 'Day'} value={String(t.dayOfWeek)} entries={DAYS.map((d, i) => ({ value: String(i), label: d }))} onSelect={(v) => set({ dayOfWeek: Number(v) })} />
        <span>at</span>
      </>}
      {t.scheduleKind === 'hourly'
        ? <Menu label="Minute" width={180} trigger={minuteItem(t.minute).label} value={String(t.minute)} entries={minutes} onSelect={(v) => set({ minute: Number(v) })} />
        : <Menu label="Time" width={180} trigger={t.time} value={t.time} entries={times.map((x) => ({ value: x, label: x }))} onSelect={(v) => set({ time: v })} />}
      <span className="text-text-2">{zoneLabel(zone)}</span>
    </>
  );
}

function EventSentence({ t, set }: { t: AutomationTrigger; set: (p: Partial<AutomationTrigger>) => void }) {
  const phrase = triggerEvents(t.kind).find((e) => e.id === t.event)?.phrase ?? t.event;
  const field = (name: 'repo' | 'branch' | 'actor', label: string, hold: string) => (
    <input className="st-input w-36" aria-label={label} placeholder={hold} value={t[name]} onChange={(e) => set({ [name]: e.target.value })} />
  );
  return (
    <>
      <span>When {phrase}</span>
      {t.kind === 'github' && <>
        <span>in</span>{field('repo', 'Repository', 'any repo (owner/name)')}
        <span>on</span>{field('branch', 'Branch', 'any branch')}
      </>}
      <span>by</span>{field('actor', 'Actor', 'anyone')}
    </>
  );
}

function AddTrigger({ disabled, onAdd }: { disabled: boolean; onAdd: (t: AutomationTrigger) => void }) {
  useConnectors(); // re-render when connector events load
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [expanded, setExpanded] = useState<TriggerKind | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const reset = () => { setOpen(false); setQuery(''); setExpanded(null); };

  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) reset(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); reset(); } };
    document.addEventListener('mousedown', down);
    document.addEventListener('keydown', key, true);
    return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key, true); };
  }, [open]);

  const kinds = triggerKinds().filter((k) => k.label.toLowerCase().includes(query.trim().toLowerCase()));
  const pick = (kind: TriggerKind, value: string) => {
    onAdd(kind === 'time' ? { ...newTrigger('time'), scheduleKind: value as ScheduleKind } : { ...newTrigger(kind), event: value });
    reset();
  };
  const subItems = (kind: TriggerKind) => (kind === 'time'
    ? SCHEDULE_PICKS.map((s) => ({ value: s.id as string, label: s.label }))
    : triggerEvents(kind).map((e) => ({ value: e.id, label: cap(e.phrase) })));

  return (
    <div ref={box} className="relative p-2">
      <Button variant="ghost" icon={Plus} disabled={disabled} aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>Add trigger</Button>
      {open && (
        <div role="menu" aria-label="Choose an automation trigger" className="glass absolute left-2 top-full z-20 mt-1 w-72 rounded-[var(--r-control)] border border-border p-1 shadow-xl">
          <label className="relative block">
            <span className="sr-only">Search triggers</span>
            <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-text-3" />
            <input autoFocus className="st-input w-full pl-8" placeholder="Search triggers" value={query} onChange={(e) => setQuery(e.target.value)} />
          </label>
          <div className="mt-1 max-h-80 overflow-y-auto">
            {kinds.length === 0 && <p className="px-3 py-4 text-center text-[length:var(--fs-meta)] text-text-3">No triggers match.</p>}
            {kinds.map((k) => k.supported ? (
              <div key={k.id}>
                <button type="button" role="menuitem" aria-expanded={expanded === k.id} className="flex min-h-8 w-full items-center gap-2 rounded-[var(--r-control)] px-2.5 text-left text-[length:var(--fs-body)] text-text hover:bg-hover" onClick={() => setExpanded(expanded === k.id ? null : k.id)}>
                  <TriggerMark kind={k.id} />
                  <span className="flex-1">{k.label}</span>
                  <ChevronRight size={14} aria-hidden className={`text-text-3 transition-transform ${expanded === k.id ? 'rotate-90' : ''}`} />
                </button>
                {expanded === k.id && subItems(k.id).map((o) => (
                  <button key={o.value} type="button" role="menuitem" className="flex min-h-8 w-full items-center rounded-[var(--r-control)] pl-9 pr-2.5 text-left text-[length:var(--fs-body)] text-text hover:bg-hover" onClick={() => pick(k.id, o.value)}>{o.label}</button>
                ))}
              </div>
            ) : (
              <div key={k.id} aria-disabled="true" title={k.note} className="flex min-h-8 items-center gap-2 px-2.5 text-[length:var(--fs-body)] text-text-3">
                <TriggerMark kind={k.id} />
                <span className="flex-1">{k.label}</span>
                <span className="text-[length:var(--fs-meta)]">No connector</span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function TriggerEditor({ triggers, timeZone, onChange }: { triggers: AutomationTrigger[]; timeZone?: string; onChange: (t: AutomationTrigger[]) => void }) {
  const patch = (i: number, p: Partial<AutomationTrigger>) => onChange(triggers.map((t, j) => (j === i ? { ...t, ...p } : t)));
  // z-10 keeps the Add trigger menu above the cards below; each glass card is its own stacking context.
  return (
    <div className="glass relative z-10 rounded-[var(--r-card)] border border-border">
      {triggers.map((t, i) => (
        <div key={t.id} className="flex min-h-10 items-center gap-3 border-b border-border px-3 py-2">
          <TriggerMark kind={t.kind} />
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 text-[length:var(--fs-body)] text-text">
            {t.kind === 'time' ? <TimeSentence t={t} zone={timeZone} set={(p) => patch(i, p)} /> : <EventSentence t={t} set={(p) => patch(i, p)} />}
          </div>
          <IconButton icon={X} label="Remove trigger" onClick={() => onChange(triggers.filter((_, j) => j !== i))} />
        </div>
      ))}
      <AddTrigger disabled={triggers.length >= MAX_TRIGGERS} onAdd={(t) => onChange([...triggers, t])} />
    </div>
  );
}
