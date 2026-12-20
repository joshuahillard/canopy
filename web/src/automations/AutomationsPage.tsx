import { useEffect, useMemo, useRef, useState } from 'react';
import { PageHeader } from '../ui';
import { useProjects } from '../projects/projects';
import { useCanopies } from '../canopies/api';
import { takeAutomationTarget } from '../automationsRoute';
import { reloadAutomations, setEnabled, useAutomations } from './api';
import { AutomationEditor } from './AutomationEditor';
import { AutomationList, type SeasonGroup } from './AutomationList';
import { RunHistory } from './RunHistory';
import { TemplateGallery } from './TemplateGallery';
import {
  draftFromAutomation, draftFromTemplate, newDraft, ownerOf, statusWord, triggerLabel, whatItDoes,
  type Automation, type Draft,
} from './model';

type Pane =
  | { kind: 'gallery'; cwd?: string }
  | { kind: 'runs'; failed?: boolean }
  | { kind: 'new'; draft: Draft; n: number }
  | { kind: 'edit'; id: string };

const NO_CANOPY = 'No Canopy';

/** The page owns ?view=automations[&canopy=<id>][&id=<automationId>]; inside a Canopy view the URL belongs to that view. */
const readUrl = () => {
  const q = new URLSearchParams(location.search);
  if (q.get('view') !== 'automations') return { canopy: null, id: null };
  return { canopy: q.get('canopy'), id: q.get('id') };
};

export function AutomationsPage({ onOpenChat, canopy }: { onOpenChat: (key: string) => void; canopy?: string }) {
  const store = useAutomations();
  const list = store?.automations ?? null;
  const zone = store?.timeZone;
  const [toggleError, setToggleError] = useState('');
  const [query, setQuery] = useState('');
  const [pane, setPane] = useState<Pane | null>(null);
  const [url, setUrl] = useState(readUrl);
  const dirty = useRef(false);
  const counter = useRef(0);
  const shownSearch = useRef(location.search);
  const scope = useRef({ canopy, generation: 0 });
  if (scope.current.canopy !== canopy) scope.current = { canopy, generation: scope.current.generation + 1 };
  const generation = scope.current.generation;
  const projects = useProjects();
  const [canopyList] = useCanopies();
  const canopies = canopyList?.canopies ?? [];
  const embedded = canopy !== undefined;
  const filter = embedded ? canopy : url.canopy;

  const folderOf = (projectId: string) => projects.projects.find((p) => p.id === projectId)?.folder ?? undefined;
  const ownerId = (a: Automation) => ownerOf(a, canopies, folderOf);
  const canopyName = (a: Automation) => { const id = ownerId(a); return id ? canopies.find((c) => c.id === id)?.name ?? null : null; };
  const localFolders = projects.projects.filter((p) => p.isLocal && !p.archived && p.folder);
  const defaultCwd = (filter ? canopies.find((c) => c.id === filter)?.cwd : undefined) || localFolders[0]?.folder || '';

  const discard = () => !dirty.current || window.confirm('Discard your unsaved changes?');
  const go = (next: Pane) => {
    if (!discard()) return false;
    dirty.current = false;
    setPane(next);
    return true;
  };
  const writeUrl = (id: string | null) => {
    if (embedded || new URLSearchParams(location.search).get('view') !== 'automations') return;
    const q = new URLSearchParams(location.search);
    if (id) q.set('id', id); else q.delete('id');
    history.pushState(null, '', `?${q}`);
    shownSearch.current = location.search;
    setUrl(readUrl());
  };
  const select = (id: string) => { if (go({ kind: 'edit', id })) writeUrl(id); };
  const begin = (draft: Draft) => go({ kind: 'new', draft: { ...draft, canopy: filter ?? null }, n: ++counter.current });

  useEffect(() => {
    // Back or Forward with unsaved edits asks first; Cancel puts the URL back and keeps the draft open.
    const onPop = () => {
      if (!discard()) { history.pushState(null, '', shownSearch.current); return; }
      shownSearch.current = location.search;
      setUrl(readUrl()); dirty.current = false; setPane(null);
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);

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
      else if (target?.id) select(target.id);
      else if (target?.cwd) go({ kind: 'gallery', cwd: target.cwd });
    };
    take();
    window.addEventListener('canopy:automation-target', take);
    return () => window.removeEventListener('canopy:automation-target', take);
  }, [canopy]); // eslint-disable-line react-hooks/exhaustive-deps

  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return (list ?? [])
      .filter((a) => !filter || ownerId(a) === filter)
      .filter((a) => !q || [a.name, whatItDoes(a), a.cwd, canopyName(a) ?? '', a.triggers.map(triggerLabel).join(' ')].join(' ').toLowerCase().includes(q));
  }, [list, query, filter, canopyList, projects]); // eslint-disable-line react-hooks/exhaustive-deps

  const groups = useMemo<SeasonGroup[]>(() => {
    const out: SeasonGroup[] = canopies.map((c) => ({ id: c.id, name: c.name, items: [] }));
    const none: SeasonGroup = { id: null, name: NO_CANOPY, items: [] };
    for (const a of visible) (out.find((g) => g.id === ownerId(a)) ?? none).items.push(a);
    return [...out, none];
  }, [visible, canopyList]); // eslint-disable-line react-hooks/exhaustive-deps

  const urlPane: Pane | null = !embedded && url.id ? { kind: 'edit', id: url.id } : null;
  const flat = groups.flatMap((g) => g.items);
  const shown: Pane | null = pane ?? urlPane ?? (list ? (flat[0] ? { kind: 'edit', id: flat[0].id } : { kind: 'gallery' }) : null);
  const selected = shown?.kind === 'edit' ? list?.find((a) => a.id === shown.id && (!filter || ownerId(a) === filter)) ?? null : null;
  const content: Pane | null = shown?.kind === 'edit' && list && !selected ? { kind: 'gallery' } : shown;

  const toggle = async (a: Automation, on: boolean) => {
    const r = await setEnabled(a.id, on);
    if (scope.current.generation === generation) setToggleError(r.ok ? '' : r.error || 'Could not change the season.');
    reloadAutomations();
  };

  const needYou = (list ?? []).filter((a) => { const t = statusWord(a.lastRun).tone; return t === 'bad' || t === 'warn'; }).length;
  const filterName = filter ? canopies.find((c) => c.id === filter)?.name : null;

  const main = () => {
    if (!content) return null;
    switch (content.kind) {
      case 'gallery':
        return <TemplateGallery onBlank={() => begin(newDraft(content.cwd || defaultCwd))} onPick={(t) => begin(draftFromTemplate(t, content.cwd || defaultCwd))} />;
      case 'runs':
        return <div className="h-full overflow-y-auto p-6"><RunHistory failedOnly={content.failed} canopy={filter} onOpenChat={onOpenChat} /></div>;
      case 'new':
        return <AutomationEditor key={content.n} initial={content.draft} automation={null} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { if (scope.current.generation === generation) dirty.current = d; }}
          onSaved={(a) => { if (scope.current.generation !== generation) return; dirty.current = false; setPane({ kind: 'edit', id: a.id }); writeUrl(a.id); }} onDeleted={() => { if (scope.current.generation !== generation) return; dirty.current = false; setPane({ kind: 'gallery' }); }} />;
      case 'edit':
        if (!selected) return null;
        return <AutomationEditor key={content.id} initial={draftFromAutomation(selected)} automation={selected} timeZone={zone} onOpenChat={onOpenChat} onDirty={(d) => { if (scope.current.generation === generation) dirty.current = d; }}
          onDeleted={() => { if (scope.current.generation === generation) { dirty.current = false; setPane(null); writeUrl(null); } }} />;
    }
  };

  return (
    <div className="relative flex h-full min-h-0 flex-col gap-2 p-2 text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader title="Seasons" subtitle={
        <>
          {filterName ? `${filterName} only. ` : ''}
          {needYou > 0
            ? <button type="button" className="text-text underline" onClick={() => go({ kind: 'runs', failed: true })}>{needYou === 1 ? '1 season' : `${needYou} seasons`} failed or needs you</button>
            : 'Every scheduled job across your Canopies.'}
        </>
      } />
      <div className="flex min-h-0 flex-1 gap-2">
      <AutomationList
        groups={groups} canopyName={canopyName} loading={list === null} query={query} onQuery={setQuery}
        activeId={content?.kind === 'edit' ? content.id : null}
        onSelect={(id) => { if (!(content?.kind === 'edit' && content.id === id)) select(id); }}
        onToggle={(a, on) => void toggle(a, on)} onNew={() => go({ kind: 'gallery' })}
        onAllRuns={() => go({ kind: 'runs' })} allRunsActive={content?.kind === 'runs'}
      />
      <main className="glass relative flex min-w-0 flex-1 flex-col overflow-hidden rounded-[var(--r-card)] border border-border">
        {toggleError && <p role="alert" className="border-b border-border px-4 py-2 text-[length:var(--fs-meta)] text-[var(--stale)]">{toggleError}</p>}
        <div className="min-h-0 flex-1">{main()}</div>
      </main>
      </div>
    </div>
  );
}
