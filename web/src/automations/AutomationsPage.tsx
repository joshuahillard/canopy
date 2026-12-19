import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { MODELS } from '../models';
import { useProjects } from '../projects/projects';
import { useCanopies } from '../canopies/api';
import { takeAutomationTarget } from '../automationsRoute';
import { listAllRuns, listAutomations, listRemoteAgents, setEnabled } from './api';
import { HealthBanner } from './HealthBanner';
import { AutomationEditor } from './AutomationEditor';
import { AutomationList } from './AutomationList';
import { CloudAgents } from './CloudAgents';
import { RunHistory } from './RunHistory';
import { TemplateGallery } from './TemplateGallery';
import {
  draftFromAutomation, draftFromTemplate, failureStreak, newDraft, ownerOf, triggerLabel,
  type Automation, type Draft, type FailureStreak,
} from './model';

type Pane =
  | { kind: 'gallery'; cwd?: string }
  | { kind: 'runs'; failed?: boolean }
  | { kind: 'agents' }
  | { kind: 'new'; draft: Draft; n: number }
  | { kind: 'edit'; id: string };

const baseName = (dir: string) => dir.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || dir;

export function AutomationsPage({ onOpenChat, canopy }: { onOpenChat: (key: string) => void; canopy?: string }) {
  const [list, setList] = useState<Automation[] | null>(null);
  const [zone, setZone] = useState<string | undefined>();
  const [error, setError] = useState('');
  const [toggleError, setToggleError] = useState('');
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<Pane | null>(null);
  const [streak, setStreak] = useState<FailureStreak | null>(null);
  const [agentNames, setAgentNames] = useState<Record<string, string>>({});
  const dirty = useRef(false);
  const counter = useRef(0);
  const scope = useRef({ canopy, generation: 0 });
  if (scope.current.canopy !== canopy) scope.current = { canopy, generation: scope.current.generation + 1 };
  const generation = scope.current.generation;
  const projects = useProjects();
  const [canopies] = useCanopies();

  const loadSeq = useRef(0);
  const load = useCallback(async () => {
    const mine = ++loadSeq.current;
    const r = await listAutomations();
    if (mine !== loadSeq.current) return; // a newer load started, so this one is stale
    if (r.ok && r.data) { setList(r.data.automations); setZone(r.data.timeZone); setError(''); return; }
    setError(r.error || 'Could not load the automations.');
    setList((prev) => prev ?? []);
  }, []);

  const streakBusy = useRef(false);
  const loadStreak = useCallback(async () => {
    if (streakBusy.current) return; // one health request at a time, so a slow answer is never replaced by an older one
    streakBusy.current = true;
    const r = await listAllRuns(200).finally(() => { streakBusy.current = false; });
    if (r.ok && r.data) setStreak(failureStreak(r.data.runs));
  }, []);

  useEffect(() => {
    void load();
    void loadStreak();
    const refresh = () => { void load(); void loadStreak(); };
    const timer = setInterval(refresh, 15_000);
    return () => clearInterval(timer);
  }, [load, loadStreak]);

  useEffect(() => {
    void listRemoteAgents().then((r) => {
      if (r.data) setAgentNames(Object.fromEntries(r.data.agents.map((a) => [a.id, a.name])));
    });
  }, []);

  const localFolders = projects.projects.filter((p) => p.isLocal && !p.archived && p.folder);
  const folderOf = (projectId: string) => projects.projects.find((p) => p.id === projectId)?.folder ?? undefined;
  const defaultCwd = (canopy ? canopies?.canopies.find((c) => c.id === canopy)?.cwd : undefined) || localFolders[0]?.folder || '';
  const projectName = (dir: string) => projects.projects.find((p) => p.folder === dir)?.name ?? (baseName(dir) || dir);
  const agentName = (id: string) => agentNames[id] ?? id;
  const modelLabel = (a: Automation) => MODELS.find((m) => m.id === a.model)?.label ?? '';

  const go = (next: Pane) => {
    if (dirty.current && !window.confirm('Discard your unsaved changes?')) return;
    dirty.current = false;
    setPane(next);
  };
  const begin = (draft: Draft) => go({ kind: 'new', draft: { ...draft, canopy: canopy ?? null }, n: ++counter.current });

  useEffect(() => {
    dirty.current = false;
    setPane(null);
    setQuery('');
    setToggleError('');
  }, [canopy]);

  useEffect(() => {
    const take = () => {
      const target = takeAutomationTarget();
      if (target?.runs === 'failed') go({ kind: 'runs', failed: true });
      else if (target?.id) go({ kind: 'edit', id: target.id });
      else if (target?.cwd) go({ kind: 'gallery', cwd: target.cwd });
    };
    take();
    window.addEventListener('canopy:automation-target', take);
    return () => window.removeEventListener('canopy:automation-target', take);
  }, [canopy]);

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list ?? [])
      .filter((a) => !canopy || ownerOf(a, canopies?.canopies ?? [], folderOf) === canopy)
      .filter((a) => !q || [a.name, a.cwd, projectName(a.cwd), a.triggers.map(triggerLabel).join(' '), modelLabel(a)].join(' ').toLowerCase().includes(q));
  }, [list, query, canopy, canopies, projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown: Pane | null = pane ?? (list ? (visible[0] ? { kind: 'edit', id: visible[0].id } : { kind: 'gallery' }) : null);
  const selected = shown?.kind === 'edit' ? list?.find((a) => a.id === shown.id
    && (!canopy || ownerOf(a, canopies?.canopies ?? [], folderOf) === canopy)) ?? null : null;
  const content: Pane | null = shown?.kind === 'edit' && list && !selected ? { kind: 'gallery' } : shown;

  const toggle = async (a: Automation, on: boolean) => {
    const r = await setEnabled(a.id, on);
    if (scope.current.generation === generation) setToggleError(r.ok ? '' : r.error || 'Could not change the automation.');
    await load();
  };

  const reload = () => void load();
  const main = () => {
    if (!content) return null;
    switch (content.kind) {
      case 'gallery':
        return <TemplateGallery onBlank={() => begin(newDraft(content.cwd || defaultCwd))} onPick={(t) => begin(draftFromTemplate(t, content.cwd || defaultCwd))} />;
      case 'runs':
        return <div className="h-full overflow-y-auto p-6"><RunHistory failedOnly={content.failed} onOpenChat={onOpenChat} /></div>;
      case 'agents':
        return <CloudAgents projectName={projectName} />;
      case 'new':
        return <AutomationEditor key={content.n} initial={content.draft} automation={null} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { if (scope.current.generation === generation) dirty.current = d; }}
          onSaved={(a) => { if (scope.current.generation !== generation) return; dirty.current = false; setPane({ kind: 'edit', id: a.id }); reload(); }} onDeleted={() => { if (scope.current.generation !== generation) return; dirty.current = false; setPane({ kind: 'gallery' }); reload(); }} />;
      case 'edit':
        if (!selected) return null;
        return <AutomationEditor key={content.id} initial={draftFromAutomation(selected)} automation={selected} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { if (scope.current.generation === generation) dirty.current = d; }}
          onSaved={reload} onDeleted={() => { if (scope.current.generation === generation) { dirty.current = false; setPane(null); } reload(); }} />;
    }
  };

  const openRuns = () => go({ kind: 'runs', failed: true });

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-2 p-2 text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      {streak && <HealthBanner streak={streak} onOpenRuns={openRuns} />}
      <div className="flex min-h-0 flex-1 gap-2">
      <AutomationList
        automations={visible} loading={list === null} query={query} onQuery={setQuery}
        activeId={content?.kind === 'edit' ? content.id : null} projectName={projectName}
        onSelect={(id) => { if (!(content?.kind === 'edit' && content.id === id)) go({ kind: 'edit', id }); }}
        onToggle={(a, on) => void toggle(a, on)} onNew={() => go({ kind: 'gallery' })}
        onAllRuns={() => go({ kind: 'runs' })} allRunsActive={content?.kind === 'runs'}
        onAgents={() => go({ kind: 'agents' })} agentsActive={content?.kind === 'agents'} agentName={agentName}
      />
      <main className="glass relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-card)] border border-border">
        {(toggleError || error) && <p role="alert" className="border-b border-border px-4 py-2 text-[length:var(--fs-meta)] text-[var(--stale)]">{toggleError || error}</p>}
        <div className="min-h-0 flex-1">{main()}</div>
      </main>
      </div>
    </div>
  );
}
