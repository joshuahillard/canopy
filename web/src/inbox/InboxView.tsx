import { useCallback, useEffect, useMemo, useState } from 'react';
import { CheckCheck, ExternalLink, RefreshCw, Search } from 'lucide-react';
import { Button, IconButton, Menu, Panel, Segmented } from '../ui';
import { Markdown, markdownStyles } from '../markdown';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { useProjects } from '../projects/projects';
import { fetchInboxDetails, fetchInboxItems, githubPrAction, githubRepos, linearTeams, useConnectors } from '../connectors/api';
import {
  applyInboxFilters, hasActiveInboxFilters, inboxFetchState, inboxItemRef, inboxItemStatus, loadInboxFilters, saveInboxFilters, type InboxFilters,
} from '../connectors/inboxFilters';
import type { GithubPrAction, InboxDetails, InboxItem, InboxProvider, LinearTeam } from '../connectors/inboxModel';
import { inboxKey, isInboxItemUnseen, markInboxSeen, seedInboxSeen, useInboxSeen } from '../connectors/inboxSeen';
import { InboxComments } from './InboxComments';
import { InboxConnectMenu } from './InboxConnectMenu';
import { InboxFiltersMenu } from './InboxFiltersMenu';
import { InboxLabelChip, InboxMiniCard, kindLabel, statusIcon } from './InboxMiniCard';
import { InboxProviderMark, PROVIDER_NAMES } from './InboxProviderMark';
import { inboxAgentPrompt, inboxAskPrompt } from './model/inboxAsk';

type Tab = 'github' | 'linear';
const PROJECT_KEY = 'canopy.inbox.project';
const fire = (name: string, detail: unknown) => window.dispatchEvent(new CustomEvent(name, { detail }));
const msg = (e: unknown, fallback: string) => (e instanceof Error ? e.message : fallback);

const prActions = (i: InboxItem): { id: GithubPrAction; label: string }[] => {
  if (i.provider !== 'github' || i.kind !== 'pr') return [];
  const s = inboxItemStatus(i);
  if (s === 'Merged') return [];
  if (s === 'Closed') return [{ id: 'reopen', label: 'Reopen' }];
  if (s === 'Draft') return [{ id: 'ready', label: 'Mark ready' }, { id: 'close', label: 'Close' }];
  return [{ id: 'merge', label: 'Merge' }, { id: 'squash', label: 'Squash and merge' }, { id: 'rebase', label: 'Rebase and merge' }, { id: 'draft', label: 'Convert to draft' }, { id: 'close', label: 'Close' }];
};

function ProjectPicker({ value, onChange }: { value: string; onChange: (folder: string) => void }) {
  const { projects } = useProjects();
  const entries = [{ value: '', label: 'No project' }, ...projects.filter((p) => p.isLocal && p.folder && !p.archived).map((p) => ({ value: p.folder!, label: p.name }))];
  const current = entries.find((e) => e.value === value) ?? entries[0];
  return <Menu label="Project" title="Project for the chat" trigger={<span className="truncate">{current.label}</span>} entries={entries} value={current.value} onSelect={onChange} width={240} />;
}

function Detail({ item, onChanged }: { item: InboxItem; onChanged: () => void }) {
  const [details, setDetails] = useState<InboxDetails | null>(null);
  const [error, setError] = useState('');
  const [confirm, setConfirm] = useState<GithubPrAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [folder, setFolder] = useState(() => localStorage.getItem(PROJECT_KEY) ?? '');
  const [nonce, setNonce] = useState(0);
  const { projects } = useProjects();
  const key = inboxKey(item);
  useEffect(() => {
    let live = true;
    setDetails(null); setError(''); setConfirm(null);
    fetchInboxDetails(item).then((d) => { if (live) setDetails(d); }, (e) => { if (live) setError(msg(e, 'Could not load details.')); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, item.updatedAt, nonce]);

  const actions = prActions(item);
  const name = PROVIDER_NAMES[item.provider];
  const ref = inboxItemRef(item);
  const Status = statusIcon(item);
  const status = item.provider === 'linear' ? item.state : inboxItemStatus(item);
  const cwd = projects.find((p) => p.isLocal && p.folder === folder)?.folder ?? undefined;
  const start = (prompt: string) => fire('canopy:new-chat', { cwd, prompt });
  const pick = (f: string) => { setFolder(f); try { localStorage.setItem(PROJECT_KEY, f); } catch { /* quota */ } };
  const run = async (action: GithubPrAction) => {
    setBusy(true); setError('');
    try { await githubPrAction(item, action); setConfirm(null); onChanged(); } catch (e) { setError(msg(e, 'The action failed.')); } finally { setBusy(false); }
  };
  const people = [item.author, ...item.assignees.map((a) => a.login)].filter((v, i, a): v is string => !!v && a.indexOf(v) === i);

  return <article aria-label={`${ref} ${item.title}`} className="min-h-0 min-w-0 flex-1 overflow-y-auto p-6">
    <style>{markdownStyles}</style>
    <p className="flex min-w-0 flex-wrap items-center gap-1.5 text-[length:var(--fs-meta)] text-[color:var(--text-2)]">
      <InboxProviderMark provider={item.provider} size={14} />
      <Status size={14} aria-hidden />
      <span>{kindLabel(item)} · {ref}</span><span aria-hidden>·</span><span>{status}</span>
      {(item.teamName || item.repo) && <><span aria-hidden>·</span><span className="min-w-0 truncate">{item.provider === 'linear' ? item.teamName || item.repo : item.repo}</span></>}
    </p>
    <h2 className="mt-2 break-words text-[length:var(--fs-page)] font-semibold leading-tight text-[color:var(--text-primary)]">{item.title}</h2>
    <p className="mt-2 text-[length:var(--fs-meta)] text-[color:var(--text-2)]">
      {people.length > 0 && <>{people.join(', ')} · </>}Updated {ago(Date.parse(item.updatedAt) || Date.now(), Date.now())}
    </p>
    <div className="mt-4 flex flex-wrap items-center gap-2">
      <Button variant="primary" onClick={() => start(inboxAgentPrompt(item, details?.body))}>Send to agent</Button>
      <ProjectPicker value={folder} onChange={pick} />
      <Button onClick={() => start(inboxAskPrompt(item, details?.body))}>Ask</Button>
      <a href={safeHref(item.url)} target="_blank" rel="noreferrer" className="nk-btn nk-btn-default"><ExternalLink size={16} />Open in {name}</a>
      {actions.length > 0 && <Menu label="Pull request actions" trigger={<span>Actions</span>} entries={actions.map((a) => ({ value: a.id, label: a.label }))} onSelect={(v) => setConfirm(v as GithubPrAction)} width={220} />}
    </div>
    {confirm && <div role="alertdialog" aria-label="Confirm action" className="cg-glass-sm mt-3 flex items-center gap-2 rounded-[var(--r-control)] border border-[var(--border)] px-3 py-2 text-[length:var(--fs-body)] text-[color:var(--text-primary)]">
      <span className="min-w-0 flex-1">{actions.find((a) => a.id === confirm)?.label} {ref} on {name}?</span>
      <Button variant="primary" disabled={busy} onClick={() => void run(confirm)}>{busy ? 'Working' : 'Confirm'}</Button>
      <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
    </div>}
    {item.labels.length > 0 && <p className="mt-4 flex flex-wrap gap-1.5">{item.labels.map((l) => <InboxLabelChip key={l.name} label={l} />)}</p>}
    {error && <p role="alert" className="mt-3 text-[length:var(--fs-body)] text-[color:var(--text-primary)]">{error}</p>}
    {!details && !error && <p role="status" className="mt-4 text-[length:var(--fs-body)] text-[color:var(--text-2)]">Loading</p>}
    {details && <>
      <div className="mt-5 text-[length:var(--fs-body)] text-[color:var(--text-primary)]">{details.body.trim() ? <Markdown text={details.body} /> : <p className="text-[color:var(--text-2)]">No description.</p>}</div>
      <InboxComments item={item} comments={details.comments} onPosted={() => setNonce((n) => n + 1)} />
    </>}
  </article>;
}

/** The full-page Inbox: provider tabs and a filterable list on the left, the selected item on the right. */
export function InboxPage({ tab, onTab }: { tab: Tab; onTab: (t: Tab) => void }) {
  const id: InboxProvider = tab;
  const name = PROVIDER_NAMES[id];
  const { list } = useConnectors();
  const signedIn = !!list?.find((c) => c.id === id)?.status.signedIn;
  const seen = useInboxSeen();
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [error, setError] = useState('');
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  const [teamsError, setTeamsError] = useState('');
  const [f, setF] = useState<InboxFilters>(() => loadInboxFilters(id));
  const [selected, setSelected] = useState<string | null>(null);
  const [reload, setReload] = useState(0);
  const hiddenTeams = seen?.hiddenLinearTeams ?? [];
  const fetchState = inboxFetchState(f);
  const teamKey = id === 'linear' ? teams.filter((t) => !hiddenTeams.includes(t.id)).map((t) => t.id).join(',') : '';
  // A hidden team means the fetch needs the team list first; without it the list would wait forever.
  const waitingTeams = id === 'linear' && hiddenTeams.length > 0 && !teams.length;
  const shownError = error || (waitingTeams ? teamsError : '');

  useEffect(() => { setF(loadInboxFilters(id)); setItems(null); setSelected(null); setError(''); }, [id]);
  useEffect(() => { saveInboxFilters(id, f); }, [id, f]);
  useEffect(() => {
    if (!signedIn || id !== 'linear') return;
    setTeamsError('');
    void linearTeams().then(setTeams, (e) => setTeamsError(msg(e, 'Could not load Linear teams.')));
  }, [id, signedIn, reload]);
  const [cloned, setCloned] = useState<string[]>([]);
  useEffect(() => { if (signedIn && id === 'github') void githubRepos().then(setCloned, () => {}); }, [id, signedIn]);
  useEffect(() => {
    if (!signedIn || waitingTeams) return;
    setError('');
    const teamIds = id === 'linear' && hiddenTeams.length > 0 ? teamKey.split(',').filter(Boolean) : undefined;
    if (teamIds && !teamIds.length) { setItems([]); return; }
    let live = true;
    fetchInboxItems(id, { state: fetchState, mine: f.assignedToMe, teamIds }).then((r) => { if (live) { setItems(r); void seedInboxSeen(r); } },
      (e) => { if (live) setError(msg(e, 'Could not load.')); });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, signedIn, waitingTeams, fetchState, f.assignedToMe, teamKey, reload]);

  const set = useCallback((p: Partial<InboxFilters>) => setF((x) => ({ ...x, ...p })), []);
  // Hidden Linear projects are saved on the server so every browser agrees; the local copy only fills in until it loads.
  const serverProjects = seen?.hiddenLinearProjects;
  const fx = useMemo(() => (serverProjects ? { ...f, hiddenLinearProjects: serverProjects } : f), [f, serverProjects]);
  const shown = useMemo(() => applyInboxFilters(items ?? [], fx, Date.now()), [items, fx]);
  const sel = shown.find((i) => inboxKey(i) === selected) ?? shown[0] ?? null;
  useEffect(() => { if (sel && isInboxItemUnseen(seen, sel)) void markInboxSeen([sel]); }, [sel, seen]);

  return <main id="main" tabIndex={-1} aria-label="Inbox" className="flex h-full min-h-0 min-w-0 flex-1 flex-col gap-4 overflow-hidden p-6 outline-none">
    <h1 className="nk-page-title">Inbox</h1>
    <div className="flex min-h-0 flex-1 gap-4">
      <Panel glass padded={false} className="flex w-[24rem] shrink-0 flex-col overflow-visible">
        <div className="flex flex-col gap-3 p-3">
          <div className="flex flex-wrap items-center gap-2">
            <Segmented label="Inbox source" value={tab} onChange={onTab} options={[{ value: 'github', label: 'GitHub' }, { value: 'linear', label: 'Linear' }]} />
            <InboxConnectMenu />
          </div>
          <div className="flex items-center gap-1" role="search">
            <label className="relative min-w-0 flex-1">
              <Search size={14} aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 -translate-y-1/2 text-[color:var(--text-2)]" />
              <input type="search" aria-label="Filter inbox" placeholder="Filter inbox" value={f.search} onChange={(e) => set({ search: e.target.value })} className="st-input !pl-8" />
            </label>
            <InboxFiltersMenu provider={id} f={fx} set={set} items={items ?? []} teams={teams} hiddenTeams={hiddenTeams} active={hasActiveInboxFilters(fx, id, hiddenTeams)} cloned={id === 'github' ? cloned : []} />
            <IconButton icon={CheckCheck} label="Mark all read" onClick={() => void markInboxSeen(shown)} />
            <IconButton icon={RefreshCw} label="Refresh" onClick={() => setReload((n) => n + 1)} />
          </div>
        </div>
        <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2" aria-label={`${name} items`}>
          {list && !signedIn ? <p className="px-2 py-3 text-[length:var(--fs-body)] text-[color:var(--text-2)]">{name} is not connected. Use Add connector.</p>
            : shownError ? <p role="alert" className="px-2 py-3 text-[length:var(--fs-body)] text-[color:var(--text-primary)]">{shownError}</p>
            : !items ? <p role="status" className="px-2 py-3 text-[length:var(--fs-body)] text-[color:var(--text-2)]">Loading</p>
            : !shown.length ? <p className="px-2 py-3 text-[length:var(--fs-body)] text-[color:var(--text-2)]">No matching items.</p>
            : <ul className="flex flex-col gap-0.5">{shown.map((i) => <li key={inboxKey(i)}>
              <InboxMiniCard item={i} active={sel ? inboxKey(i) === inboxKey(sel) : false} unseen={isInboxItemUnseen(seen, i)} onSelect={() => setSelected(inboxKey(i))} />
            </li>)}</ul>}
        </div>
      </Panel>
      <Panel glass padded={false} className="flex min-w-0 flex-1 overflow-hidden">
        {sel ? <Detail item={sel} onChanged={() => setReload((n) => n + 1)} />
          : <p className="m-auto text-[length:var(--fs-body)] text-[color:var(--text-2)]">Select an item to see its details.</p>}
      </Panel>
    </div>
  </main>;
}
