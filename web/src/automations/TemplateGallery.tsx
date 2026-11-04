import { useState } from 'react';
import { AlertCircle, CheckCircle, CircleDot, Clock, File, Gauge, GitPullRequest, Inbox, Lock, Plus, Search, StickyNote, Terminal, type LucideIcon } from 'lucide-react';
import { AUTOMATION_TEMPLATES, AUTOMATION_TEMPLATE_CATEGORIES, templatesForCategory } from './templates';

type Template = (typeof AUTOMATION_TEMPLATES)[number];

const ICONS: Record<string, LucideIcon> = {
  search: Search, alert: AlertCircle, file: File, check: CheckCircle, lock: Lock,
  pr: GitPullRequest, inbox: Inbox, gauge: Gauge, terminal: Terminal, note: StickyNote,
};

export function TriggerMark({ kind, size = 12 }: { kind: string; size?: number }) {
  const Icon = kind === 'github' ? GitPullRequest : kind === 'linear' ? CircleDot : Clock;
  return <Icon size={size} strokeWidth={1.75} aria-hidden className="shrink-0" />;
}

const card = 'flex min-h-37 flex-col rounded-xl border p-4 text-left hover:bg-hover';
const disc = 'grid size-9 shrink-0 place-items-center rounded-full bg-[var(--raised)] text-text-2';

export function TemplateGallery({ onBlank, onPick }: { onBlank: () => void; onPick: (t: Template) => void }) {
  const [category, setCategory] = useState<string>('popular');
  const templates = templatesForCategory(category as never) as Template[];
  return (
    <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-none">
      <div className="mx-auto w-full max-w-5xl px-8 pb-10 pt-5">
        <h1 className="text-[length:var(--fs-page)] font-semibold leading-tight text-text">New automation</h1>
        <p className="mt-1.5 text-[length:var(--fs-body)] text-text-2">Pick an example or start from scratch.</p>
        <div className="mt-4 flex flex-wrap gap-1.5" role="group" aria-label="Template categories">
          {AUTOMATION_TEMPLATE_CATEGORIES.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === category} onClick={() => setCategory(c.id)}
              className={`h-7 rounded-full px-3 text-[length:var(--fs-meta)] font-medium ${c.id === category ? 'bg-[var(--raised)] text-text' : 'text-text-2 hover:bg-hover hover:text-text'}`}>
              {c.label}
            </button>
          ))}
        </div>
        <div className="mt-4 grid grid-cols-1 gap-3 min-[780px]:grid-cols-2">
          <button type="button" onClick={onBlank} className={`${card} border-dashed border-border`}>
            <div className="flex gap-3">
              <span className={disc}><Plus size={16} strokeWidth={1.75} aria-hidden /></span>
              <span className="min-w-0">
                <span className="block text-[length:var(--fs-body)] font-medium text-text">Start from scratch</span>
                <span className="mt-1 block text-[length:var(--fs-meta)] leading-snug text-text-2">Write your own instructions and choose a trigger.</span>
              </span>
            </div>
          </button>
          {templates.map((t) => {
            const Icon = ICONS[t.icon] ?? File;
            return (
              <button key={t.id} type="button" onClick={() => onPick(t)} className={`${card} border-border`}>
                <div className="flex gap-3">
                  <span className={disc}><Icon size={16} strokeWidth={1.75} aria-hidden /></span>
                  <span className="min-w-0">
                    <span className="block text-[length:var(--fs-body)] font-medium text-text">{t.name}</span>
                    <span className="mt-1 block text-[length:var(--fs-meta)] leading-snug text-text-2">{t.description}</span>
                  </span>
                </div>
                <span className="mt-auto flex min-w-0 items-center gap-1.5 pt-3 text-[length:var(--fs-quiet)] text-text-2">
                  <TriggerMark kind={t.trigger.kind} />
                  <span className="min-w-0 truncate">{t.triggerLabel}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
