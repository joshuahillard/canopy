import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MODELS } from '../models';
import { useCanopies } from '../canopies/api';
import { useProjects } from '../projects/projects';
import { AutomationEditor } from './AutomationEditor';
import { CloudAgents } from './CloudAgents';
import { AutomationList } from './AutomationList';
import { RunHistory } from './RunHistory';
import { TemplateGallery } from './TemplateGallery';
import { takeAutomationTarget } from '../automationsRoute';
import { listAutomations, listRemoteAgents, setEnabled } from './api';
import { draftFromAutomation, draftFromTemplate, newDraft, triggerLabel, type Automation, type Draft, ownerOf } from './model';

type Pane = { kind: 'gallery'; cwd?: string } | { kind: 'runs' } | { kind: 'agents' } | { kind: 'new'; draft: Draft; n: number } | { kind: 'edit'; id: string };

export function AutomationsPage({ onOpenChat, canopy }: { onOpenChat: (key: string) => void; canopy?: string }) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [zone, setZone] = useState<string | undefined>(undefined);
  const [error, setError] = useState('');
  const [toggleError, setToggleError] = useState('');
  const dirty = useRef(false);
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<Pane | null>(null);
  const projects = useProjects();
  const [canopyData] = useCanopies();
  const canopies = canopyData?.canopies ?? [];
  const folderOf = useCallback((id: string) => projects.projects.find((p) => p.id === id)?.folder ?? undefined, [projects.projects]);
  const cwd = (canopy ? canopies.find((c) => c.id === canopy)?.cwd : undefined)
    || (projects.projects.find((p) => p.isLocal && p.folder && !p.archived)?.folder ?? undefined);
  const names = useMemo(() => new Map(projects.projects.filter((p) => p.folder).map((p) => [p.folder!, p.name])), [projects.projects]);
  const projectName = useCallback((dir: string) => names.get(dir) ?? dir.split(/[\\/]/).filter(Boolean).pop() ?? dir, [names]);

  const [agentNames, setAgentNames] = useState<Map<string, string>>(new Map());
  useEffect(() => { void listRemoteAgents().then((r) => r.data && setAgentNames(new Map(r.data.agents.map((a) => [a.id, a.name])))); }, []);
  const agentName = useCallback((id: string) => agentNames.get(id) ?? id, [agentNames]);

  const load = useCallback(async () => {
    const r = await listAutomations();
    if (r.ok && r.data) { setList(r.data.automations); setZone(r.data.timeZone); setError(''); }
    else { setError(r.error ?? 'Could not load automations'); setList((p) => p ?? []); }
  }, []);
  useEffect(() => { void load(); const t = setInterval(load, 15_000); return () => clearInterval(t); }, [load]);

  // Before a pick, open the first automation, or the gallery when there are none.
  const shown: Pane = pane ?? (list?.length ? { kind: 'edit', id: list[0].id } : { kind: 'gallery' });
  const selected = shown.kind === 'edit' ? list?.find((a) => a.id === shown.id) ?? null : null;
  const effective: Pane = shown.kind === 'edit' && list && !selected ? { kind: 'gallery' } : shown;

  const q = query.trim().toLowerCase();
  const visible = (list ?? []).filter((a) => !canopy || ownerOf(a, canopies, folderOf) === canopy).filter((a) => !q || `${a.name} ${a.cwd} ${projectName(a.cwd)} ${a.triggers.map(triggerLabel).join(' ')} ${MODELS.find((m) => m.id === a.model)?.label ?? ''}`.toLowerCase().includes(q));
  const toggle = async (a: Automation, on: boolean) => {
    const r = await setEnabled(a.id, on);
    setToggleError(r.ok ? '' : r.error ?? 'Request failed');
    await load();
  };
  const go = (next: Pane) => {
    if (dirty.current && !window.confirm('Discard your unsaved changes to this automation?')) return;
    setPane(next);
  };
  const begin = (draft: Draft) => setPane({ kind: 'new', draft, n: Date.now() });
  const shownError = toggleError || error;
  useEffect(() => {
    const take = () => {
      const t = takeAutomationTarget();
      if (t?.id) go({ kind: 'edit', id: t.id });
      else if (t?.cwd) go({ kind: 'gallery', cwd: t.cwd });
    };
    take();
    window.addEventListener('canopy:automation-target', take);
    return () => window.removeEventListener('canopy:automation-target', take);
  }, [canopy]);

  return (
    <div className="relative flex min-h-0 min-w-0 flex-1 gap-2 p-2 text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <AutomationList automations={visible} loading={list === null} query={query} onQuery={setQuery}
        activeId={effective.kind === 'edit' ? effective.id : null} projectName={projectName}
        onSelect={(id) => { if (effective.kind !== 'edit' || effective.id !== id) go({ kind: 'edit', id }); }} onToggle={toggle}
        onNew={() => go({ kind: 'gallery' })} onAllRuns={() => go({ kind: 'runs' })} allRunsActive={effective.kind === 'runs'}
        onAgents={() => go({ kind: 'agents' })} agentsActive={effective.kind === 'agents'} agentName={agentName} />
      <main className="glass relative z-[1] flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-card)]">
        {shownError && <p role="alert" className="m-4 shrink-0 rounded-[var(--r-control)] border border-[var(--stale)] px-3 py-2 text-[length:var(--fs-meta)] text-text">{shownError}</p>}
        {effective.kind === 'gallery' && (
          <TemplateGallery onBlank={() => begin({ ...newDraft(effective.cwd ?? cwd), canopy })} onPick={(t) => begin({ ...draftFromTemplate(t, effective.cwd ?? cwd), canopy })} />
        )}
        {effective.kind === 'runs' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-6"><RunHistory onOpenChat={onOpenChat} /></div>
        )}
        {effective.kind === 'agents' && (
          <div className="min-h-0 flex-1 overflow-y-auto p-6"><CloudAgents projectName={projectName} /></div>
        )}
        {effective.kind === 'new' && (
          <AutomationEditor key={effective.n} initial={effective.draft} automation={null} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { dirty.current = d; }}
            onSaved={(a) => { setPane({ kind: 'edit', id: a.id }); void load(); }} onDeleted={() => setPane({ kind: 'gallery' })} />
        )}
        {effective.kind === 'edit' && selected && (
          <AutomationEditor key={selected.id} initial={draftFromAutomation(selected)} automation={selected} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { dirty.current = d; }}
            onSaved={() => void load()} onDeleted={() => { setPane(null); void load(); }} />
        )}
      </main>
    </div>
  );
}
