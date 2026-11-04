import { useCallback, useEffect, useMemo, useState } from 'react';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { AutomationEditor } from './AutomationEditor';
import { AutomationList } from './AutomationList';
import { RunHistory } from './RunHistory';
import { TemplateGallery } from './TemplateGallery';
import { listAutomations, setEnabled } from './api';
import { draftFromAutomation, draftFromTemplate, newDraft, triggerLabel, type Automation, type Draft } from './model';

type Pane = { kind: 'gallery' } | { kind: 'runs' } | { kind: 'new'; draft: Draft; n: number } | { kind: 'edit'; id: string };

export function AutomationsPage({ onOpenChat }: { onOpenChat: (key: string) => void }) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<Pane | null>(null);
  const projects = useProjects();
  const cwd = projects.projects.find((p) => p.isLocal && p.folder && !p.archived)?.folder ?? undefined;
  const names = useMemo(() => new Map(projects.projects.filter((p) => p.folder).map((p) => [p.folder!, p.name])), [projects.projects]);
  const projectName = useCallback((dir: string) => names.get(dir) ?? dir.split(/[\\/]/).filter(Boolean).pop() ?? dir, [names]);

  const load = useCallback(async () => {
    const r = await listAutomations();
    if (r.ok && r.data) { setList(r.data.automations); setError(''); }
    else { setError(r.error ?? 'Could not load automations'); setList((p) => p ?? []); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  // Before a pick, open the first automation, or the gallery when there are none.
  const shown: Pane = pane ?? (list?.length ? { kind: 'edit', id: list[0].id } : { kind: 'gallery' });
  const selected = shown.kind === 'edit' ? list?.find((a) => a.id === shown.id) ?? null : null;
  const effective: Pane = shown.kind === 'edit' && list && !selected ? { kind: 'gallery' } : shown;

  const q = query.trim().toLowerCase();
  const visible = (list ?? []).filter((a) => !q || `${a.name} ${a.cwd} ${projectName(a.cwd)} ${a.triggers.map(triggerLabel).join(' ')} ${MODELS.find((m) => m.id === a.model)?.label ?? ''}`.toLowerCase().includes(q));
  const toggle = async (a: Automation, on: boolean) => {
    const r = await setEnabled(a.id, on);
    if (!r.ok) setError(r.error ?? 'Request failed');
    await load();
  };
  const begin = (draft: Draft) => setPane({ kind: 'new', draft, n: Date.now() });

  return (
    <div className="flex min-h-0 min-w-0 flex-1 text-text">
      <AutomationList automations={visible} loading={list === null} query={query} onQuery={setQuery}
        activeId={effective.kind === 'edit' ? effective.id : null} projectName={projectName}
        onSelect={(id) => setPane({ kind: 'edit', id })} onToggle={toggle}
        onNew={() => setPane({ kind: 'gallery' })} onAllRuns={() => setPane({ kind: 'runs' })} allRunsActive={effective.kind === 'runs'} />
      <main className="flex min-h-0 min-w-0 flex-1 flex-col">
        {error && <p role="alert" className="m-4 shrink-0 rounded-[var(--radius-s)] border border-border px-3 py-2 text-[length:var(--fs-meta)] text-[var(--stale)]">{error}</p>}
        {effective.kind === 'gallery' && (
          <TemplateGallery onBlank={() => begin(newDraft(cwd))} onPick={(t) => begin(draftFromTemplate(t, cwd))} />
        )}
        {effective.kind === 'runs' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-6"><RunHistory onOpenChat={onOpenChat} /></div>
        )}
        {effective.kind === 'new' && (
          <AutomationEditor key={effective.n} initial={effective.draft} automation={null} onOpenChat={onOpenChat}
            onSaved={(a) => { setPane({ kind: 'edit', id: a.id }); void load(); }} onDeleted={() => setPane({ kind: 'gallery' })} />
        )}
        {effective.kind === 'edit' && selected && (
          <AutomationEditor key={selected.id} initial={draftFromAutomation(selected)} automation={selected} onOpenChat={onOpenChat}
            onSaved={() => void load()} onDeleted={() => { setPane(null); void load(); }} />
        )}
      </main>
    </div>
  );
}
