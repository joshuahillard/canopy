import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronRight, CircleDot, Clock, GitBranch, Github, Plus, Search, X } from 'lucide-react';
import { Menu } from '../ui';
import { DAYS, TRIGGER_EVENTS, TRIGGER_KINDS, newTrigger, type AutomationTrigger } from './model';

const MAX_TRIGGERS = 8;
const NO_CONNECTOR = 'No connector in Canopy';
const SCHEDULES = [{ id: 'hourly', label: 'Hourly' }, { id: 'daily', label: 'Daily' }, { id: 'weekdays', label: 'Weekdays' }, { id: 'weekly', label: 'Weekly' }];
const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export function TriggerMark({ kind, size = 14, className = 'text-text-3' }: { kind: string; size?: number; className?: string }) {
  const Icon = kind === 'time' ? Clock : kind === 'github' ? Github : kind === 'linear' ? CircleDot : GitBranch;
  return <Icon size={size} className={`shrink-0 ${className}`} aria-hidden />;
}

const eventLabel = (kind: string, event: string) => TRIGGER_EVENTS[kind as AutomationTrigger['kind']]?.find((e) => e.id === event)?.label ?? event;

const TIMES = Array.from({ length: 24 }, (_, h) => [`${String(h).padStart(2, '0')}:00`, `${String(h).padStart(2, '0')}:30`]).flat();
const MINUTES = [0, 15, 30, 45];
const timeZone = () => {
  const o = -new Date().getTimezoneOffset();
  const a = Math.abs(o);
  return `GMT${o < 0 ? '-' : '+'}${Math.floor(a / 60)}${a % 60 ? `:${String(a % 60).padStart(2, '0')}` : ''}`;
};

function Pill({ label, value, options, onChange }: { label: string; value: string; options: { value: string; label: string }[]; onChange: (v: string) => void }) {
  const shown = options.find((o) => o.value === value)?.label ?? value;
  return <Menu label={label} trigger={<span>{shown}</span>} entries={options} value={value} onSelect={onChange} width={180} />;
}

const field = 'st-input !w-36 !min-h-8';

function TimeSentence({ trigger, onChange }: { trigger: AutomationTrigger; onChange: (t: AutomationTrigger) => void }) {
  const k = trigger.scheduleKind;
  const prefix = k === 'hourly' ? 'Every hour at' : k === 'daily' ? 'Every day at' : k === 'weekdays' ? 'Every weekday at' : 'Every week on';
  const times = TIMES.includes(trigger.time) ? TIMES : [trigger.time, ...TIMES];
  return <>
    <span>{prefix}</span>
    {k === 'weekly' && <>
      <Pill label="Day" value={String(trigger.dayOfWeek)} options={DAYS.map((d, i) => ({ value: String(i), label: d }))} onChange={(v) => onChange({ ...trigger, dayOfWeek: Number(v) })} />
      <span>at</span>
    </>}
    {k === 'hourly'
      ? <Pill label="Minute" value={String(trigger.minute)} options={MINUTES.map((m) => ({ value: String(m), label: `:${String(m).padStart(2, '0')}` }))} onChange={(v) => onChange({ ...trigger, minute: Number(v) })} />
      : <Pill label="Time" value={trigger.time} options={times.map((t) => ({ value: t, label: t }))} onChange={(v) => onChange({ ...trigger, time: v })} />}
    <span className="text-text-2">{timeZone()}</span>
  </>;
}

function EventSentence({ trigger, onChange }: { trigger: AutomationTrigger; onChange: (t: AutomationTrigger) => void }) {
  const github = trigger.kind === 'github';
  return <>
    <span>When {eventLabel(trigger.kind, trigger.event)}</span>
    {github && <>
      <span>in</span>
      <input className={field} aria-label="Repository" placeholder="Any repo (owner/name)" value={trigger.repo} onChange={(e) => onChange({ ...trigger, repo: e.target.value })} />
      <span>on</span>
      <input className={field} aria-label="Branch" placeholder="Any branch" value={trigger.branch} onChange={(e) => onChange({ ...trigger, branch: e.target.value })} />
    </>}
    <span>by</span>
    <input className={field} aria-label="Actor" placeholder="Anyone" value={trigger.actor} onChange={(e) => onChange({ ...trigger, actor: e.target.value })} />
  </>;
}

function TriggerRow({ trigger, onChange, onRemove }: { trigger: AutomationTrigger; onChange: (t: AutomationTrigger) => void; onRemove: () => void }) {
  return (
    <div className="group flex min-h-10 items-center gap-2.5 py-1">
      <TriggerMark kind={trigger.kind} />
      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-1.5 gap-y-1 text-[length:var(--fs-body)] text-text">
        {trigger.kind === 'time' ? <TimeSentence trigger={trigger} onChange={onChange} /> : <EventSentence trigger={trigger} onChange={onChange} />}
      </div>
      <button type="button" aria-label="Remove trigger" title="Remove trigger" onClick={onRemove}
        className="grid size-7 shrink-0 place-items-center rounded-md text-text-2 opacity-60 hover:bg-hover hover:text-text hover:opacity-100 focus-visible:opacity-100 group-hover:opacity-100">
        <X size={14} />
      </button>
    </div>
  );
}

function AddTrigger({ disabled, onAdd }: { disabled: boolean; onAdd: (t: AutomationTrigger) => void }) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const close = () => { setOpen(false); setCategory(null); setQuery(''); };
  useEffect(() => {
    if (!open) return;
    const down = (e: MouseEvent) => {
      if (!box.current?.contains(e.target as Node)) { setOpen(false); setCategory(null); setQuery(''); }
    };
    document.addEventListener('mousedown', down);
    return () => document.removeEventListener('mousedown', down);
  }, [open]);
  const kinds = useMemo(() => TRIGGER_KINDS.filter((k) => k.label.toLowerCase().includes(query.toLowerCase())), [query]);
  const pick = (kind: string, event: string) => {
    const t = newTrigger(kind as AutomationTrigger['kind']);
    onAdd(kind === 'time' ? { ...t, scheduleKind: event as AutomationTrigger['scheduleKind'] } : { ...t, event });
    close();
  };
  return (
    <div ref={box} className="relative" onKeyDown={(e) => { if (e.key === 'Escape') { e.stopPropagation(); close(); } }}>
      <button type="button" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => (open ? close() : setOpen(true))}
        className="flex h-12 w-full items-center gap-2 px-3 text-left text-[length:var(--fs-body)] text-text-2 hover:bg-hover hover:text-text disabled:pointer-events-none disabled:opacity-50">
        <Plus size={14} aria-hidden />Add trigger
      </button>
      {open && (
        <div role="menu" aria-label="Choose automation trigger" className="absolute left-2 top-full z-30 mt-1 w-72 overflow-hidden rounded-[var(--r-card)] border border-border-strong bg-raised shadow-lg">
          <label className="flex h-11 items-center gap-2.5 border-b border-border px-3 text-text-2 focus-within:text-text">
            <Search size={14} aria-hidden />
            <span className="sr-only">Search triggers</span>
            <input autoFocus value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search triggers"
              className="min-w-0 flex-1 bg-transparent text-[length:var(--fs-body)] text-text outline-none placeholder:text-text-3" />
          </label>
          <div className="max-h-80 overflow-y-auto p-1">
            {kinds.map((k) => {
              const events = k.id === 'time' ? SCHEDULES : TRIGGER_EVENTS[k.id] ?? [];
              const expanded = category === k.id && k.supported;
              return (
                <div key={k.id}>
                  <button type="button" role="menuitem" aria-expanded={k.supported ? expanded : undefined} aria-disabled={k.supported ? undefined : true}
                    title={k.supported ? undefined : (k.note ?? NO_CONNECTOR)}
                    onClick={() => k.supported && setCategory(expanded ? null : k.id)}
                    className={`flex h-9 w-full items-center gap-2 rounded-[var(--r-control)] px-2 text-left text-[length:var(--fs-body)] ${k.supported ? 'text-text hover:bg-hover' : 'cursor-default text-text-3'}`}>
                    <TriggerMark kind={k.id} className={k.supported ? 'text-text-2' : 'text-text-3'} />
                    <span className="min-w-0 flex-1 truncate">{k.label}</span>
                    {k.supported
                      ? <ChevronRight size={14} className={`text-text-2 transition-transform ${expanded ? 'rotate-90' : ''}`} aria-hidden />
                      : <span className="shrink-0 text-[length:var(--fs-chip)]">{NO_CONNECTOR}</span>}
                  </button>
                  {expanded && events.map((ev) => (
                    <button key={ev.id} type="button" role="menuitem" onClick={() => pick(k.id, ev.id)}
                      className="flex h-9 w-full items-center rounded-[var(--r-control)] pl-[calc(var(--icon-col)+0.5rem)] pr-2 text-left text-[length:var(--fs-body)] text-text hover:bg-hover">
                      {cap(ev.label)}
                    </button>
                  ))}
                </div>
              );
            })}
            {!kinds.length && <p className="px-2 py-5 text-center text-[length:var(--fs-meta)] text-text-2">No matching triggers</p>}
          </div>
        </div>
      )}
    </div>
  );
}

export function TriggerEditor({ triggers, onChange }: { triggers: AutomationTrigger[]; onChange: (triggers: AutomationTrigger[]) => void }) {
  return (
    <div className="rounded-md border border-border">
      {triggers.length > 0 && (
        <ul className="border-b border-border px-3 py-1.5">
          {triggers.map((t) => (
            <li key={t.id}>
              <TriggerRow trigger={t} onChange={(next) => onChange(triggers.map((x) => (x.id === next.id ? next : x)))} onRemove={() => onChange(triggers.filter((x) => x.id !== t.id))} />
            </li>
          ))}
        </ul>
      )}
      <AddTrigger disabled={triggers.length >= MAX_TRIGGERS} onAdd={(t) => onChange([...triggers, t])} />
    </div>
  );
}
