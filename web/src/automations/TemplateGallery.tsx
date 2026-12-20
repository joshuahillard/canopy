import { useState } from 'react';
import {
  CircleCheck, CircleDot, Clock, FileText, Gauge, GitPullRequest, Inbox, Lock, NotebookPen, Plus, Search, Terminal, TriangleAlert, type LucideIcon,
} from 'lucide-react';
import { Segmented } from '../ui';
import type { TriggerKind } from './model';
import { AUTOMATION_TEMPLATE_CATEGORIES, templatesForCategory, type AutomationTemplate, type TemplateCategoryId, type TemplateIcon } from './templates';

const ICONS: Record<TemplateIcon, LucideIcon> = { Search, TriangleAlert, FileText, CircleCheck, Lock, GitPullRequest, Inbox, Gauge, Terminal, NotebookPen };

export function TriggerMark({ kind, size = 12 }: { kind: TriggerKind; size?: number }) {
  const Icon = kind === 'github' ? GitPullRequest : kind === 'linear' ? CircleDot : Clock;
  return <Icon size={size} strokeWidth={1.75} aria-hidden className="shrink-0" />;
}

const card = 'cg-glass-sm flex min-h-37 flex-col gap-3 rounded-[var(--r-card)] border p-4 text-left transition hover:brightness-125';
const disc = 'flex size-9 items-center justify-center rounded-full bg-raised';

export function TemplateGallery({ onBlank, onPick }: { onBlank: () => void; onPick: (t: AutomationTemplate) => void }) {
  const [category, setCategory] = useState<TemplateCategoryId>('popular');
  return (
    <div className="h-full overflow-y-auto">
      <div className="mx-auto flex max-w-5xl flex-col gap-5 px-8 py-8">
        <header>
          <h1 className="text-[length:var(--fs-page)] font-semibold text-text">New season</h1>
          <p className="mt-1 text-[length:var(--fs-body)] text-text-2">Pick an example season to adjust, or begin with an empty one.</p>
        </header>
        <Segmented label="Template categories" className="flex-wrap" value={category} onChange={setCategory} options={AUTOMATION_TEMPLATE_CATEGORIES.map((c) => ({ value: c.id, label: c.label }))} />
        <div className="grid grid-cols-1 gap-3 min-[780px]:grid-cols-2">
          <button type="button" className={`${card} border-dashed border-border`} onClick={onBlank}>
            <span className={disc}><Plus size={16} aria-hidden /></span>
            <span className="text-[length:var(--fs-title)] font-semibold text-text">Start from scratch</span>
            <span className="text-[length:var(--fs-meta)] text-text-2">Write your own instructions and choose when it runs.</span>
          </button>
          {templatesForCategory(category).map((t) => {
            const Icon = ICONS[t.icon];
            return (
              <button key={t.id} type="button" className={`${card} border-border`} onClick={() => onPick(t)}>
                <span className={disc}><Icon size={16} aria-hidden /></span>
                <span className="text-[length:var(--fs-title)] font-semibold text-text">{t.name}</span>
                <span className="text-[length:var(--fs-meta)] text-text-2">{t.description}</span>
                <span className="mt-auto flex items-center gap-1.5 text-[length:var(--fs-meta)] text-text-2"><TriggerMark kind={t.trigger.kind} />{t.triggerLabel}</span>
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
