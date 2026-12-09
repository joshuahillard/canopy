import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Bell, CalendarDays, CheckCheck, ChevronLeft, ExternalLink, Mail, RefreshCw, Search } from 'lucide-react';
import { fetchInboxDetails, fetchLinearDrafts, fetchInboxItems, githubPrAction, githubRepos, inboxAuthError, inboxConnectors, linearTeams, loadConnectors, useConnectors } from '../connectors/api';
import { ConnectorIcon } from '../connectors/ConnectorIcon';
import { SignInPanel, useSignIn } from '../connectors/useSignIn';
import { applyInboxFilters, hasActiveInboxFilters, inboxFetchState, inboxItemRef, inboxItemStatus, loadInboxFilters, saveInboxFilters } from '../connectors/inboxFilters';
import type { InboxFilters } from '../connectors/inboxFilters';
import type { GithubPrAction, InboxDetails, InboxItem, LinearTeam } from '../connectors/inboxModel';
import { inboxKey, isInboxItemUnseen, markInboxSeen, seedInboxSeen, useInboxSeen } from '../connectors/inboxSeen';
import { Markdown, markdownStyles } from '../markdown';
import { useProjects } from '../projects/projects';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { Button, IconButton, Menu, PageHeader, Panel, Segmented } from '../ui';
import { InboxComments } from './InboxComments';
import { GithubCommentBody } from './githubCommentRender';
import { InboxConnectMenu, openInboxSettings } from './InboxConnectMenu';
import { InboxFiltersMenu } from './InboxFiltersMenu';
import { DraftPane, PostedPane } from './DraftPane';
import { DraftCard, InboxLabelChip, InboxMiniCard, kindLabel, statusIcon } from './InboxMiniCard';
import { InboxProviderMark, PROVIDER_NAMES } from './InboxProviderMark';
import { inboxAgentPrompt, inboxAskPrompt } from './model/inboxAsk';
import type { InboxTab } from './route';
import { useNotifications } from '../notify/api';
import { AttentionTab, attentionCount } from '../notify/AttentionTab';
import type { Notify } from '../notify/AttentionTab';
import { NotificationsPage } from '../notify/NotificationsPage';
import { notifVariant } from '../notify/variant';
import { BP_PHONE, useViewportWidth } from '../layout';

// Below this viewport width the three day columns do not fit, so the single list shows.
const BP_DAY = 1280;
import { DayView, meetingSpan } from './DayView';

const PROJECT_KEY = 'canopy.inbox.project';
const readProject = () => { try { return localStorage.getItem(PROJECT_KEY) ?? ''; } catch { return ''; } };
const newChat = (cwd: string | undefined, prompt: string) => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd, prompt } }));
const errText = (e: unknown, fallback: string) => (e instanceof Error && e.message ? e.message : fallback);

const PR_ACTIONS: Record<ReturnType<typeof inboxItemStatus>, { value: GithubPrAction; label: string }[]> = {
  Merged: [],
  Closed: [{ value: 'reopen', label: 'Reopen' }],
  Draft: [{ value: 'ready', label: 'Mark ready' }, { value: 'close', label: 'Close' }],
  Open: [
    { value: 'merge', label: 'Merge' }, { value: 'squash', label: 'Squash and merge' }, { value: 'rebase', label: 'Rebase and merge' },
    { value: 'draft', label: 'Convert to draft' }, { value: 'close', label: 'Close' },
  ],
};

function ProjectPicker({ value, onChange }: { value: string; onChange: (folder: string) => void }) {
  const { projects } = useProjects();
  const local = projects.filter((p) => p.isLocal && !p.archived && p.folder);
  const current = local.find((p) => p.folder === value);
  return (
    <Menu
      label="Project"
      title="Project for the new chat"
      value={current?.folder ?? ''}
      onSelect={onChange}
      trigger={<span className="max-w-40 truncate">{current?.name ?? 'No project'}</span>}
      entries={[{ value: '', label: 'No project' }, ...local.map((p) => ({ value: p.folder!, label: p.name }))]}
    />
  );
}

function Detail({ item, onChanged }: { item: InboxItem; onChanged: () => void }) {
  const [details, setDetails] = useState<InboxDetails | null>(null);
  const [error, setError] = useState('');
  const [nonce, setNonce] = useState(0);
  const [confirm, setConfirm] = useState<{ value: GithubPrAction; label: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [project, setProject] = useState(readProject);
  const { projects } = useProjects();
  const { list } = useConnectors();
  const providerName = PROVIDER_NAMES[item.provider] ?? list?.find((c) => c.id === item.provider)?.name ?? item.provider;
  const key = inboxKey(item);

  useEffect(() => {
    let stale = false;
    setDetails(null);
    setError('');
    setConfirm(null);
    fetchInboxDetails(item).then((d) => { if (!stale) setDetails(d); }, (e) => { if (!stale) setError(errText(e, 'Could not load this item.')); });
    return () => { stale = true; };
  }, [key, item.updatedAt, nonce]); // eslint-disable-line react-hooks/exhaustive-deps

  const pick = (folder: string) => {
    setProject(folder);
    try { localStorage.setItem(PROJECT_KEY, folder); } catch { /* storage unavailable */ }
  };
  const cwd = projects.find((p) => p.isLocal && p.folder === project)?.folder ?? undefined;
  const body = details?.body ?? '';
  const Icon = statusIcon(item);
  const status = item.provider === 'github' ? inboxItemStatus(item) : item.state || inboxItemStatus(item);
  const where = item.provider === 'linear' ? item.teamName : item.repo;
  const people = [...new Set([item.author, ...item.assignees.map((a) => a.login)].filter(Boolean))].join(', ');
  const href = safeHref(item.url || details?.url || '');
  const actions = item.kind === 'pr' ? PR_ACTIONS[inboxItemStatus(item)] : [];

  const inFlight = useRef(false);
  const run = async () => {
    if (!confirm || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      await githubPrAction(item, confirm.value);
      setConfirm(null);
      onChanged();
    } catch (e) {
      setError(errText(e, 'That action did not work.'));
    } finally { inFlight.current = false; setBusy(false); }
  };

  return (
    <article aria-label={`${inboxItemRef(item)} ${item.title}`} className="h-full overflow-y-auto p-6">
      <style>{markdownStyles}</style>
      <div className="flex items-center gap-1.5 text-[length:var(--fs-meta)] text-[var(--text-2)]">
        {item.mail || item.meeting ? <>
          {item.meeting ? <CalendarDays size={14} aria-hidden /> : <Mail size={14} aria-hidden />}
          <span>{kindLabel(item)}</span>
          {item.mail && item.mail.messages > 1 && <span>· {item.mail.messages} messages</span>}
        </> : <>
          <InboxProviderMark provider={item.provider} size={14} />
          <Icon size={14} aria-hidden />
          <span>{kindLabel(item)} {inboxItemRef(item)}</span>
          <span>· {status}</span>
        </>}
        {where && <span>· {where}</span>}
      </div>
      <h2 className="mt-2 text-[length:var(--fs-page)] font-semibold">{item.title}</h2>
      <p className="mt-1 text-[length:var(--fs-meta)] text-[var(--text-2)]">{item.meeting
        ? [meetingSpan(item.meeting), item.meeting.location, item.meeting.attendees.length ? `${item.meeting.attendees.length} people` : ''].filter(Boolean).join(' · ')
        : `${people ? `${people} · ` : ''}Updated ${ago(Date.parse(item.updatedAt) || Date.now(), Date.now())}`}</p>
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <Button variant="primary" onClick={() => newChat(cwd, inboxAgentPrompt(item, body))}>Send to agent</Button>
        <ProjectPicker value={project} onChange={pick} />
        <Button onClick={() => newChat(cwd, inboxAskPrompt(item, body))}>Ask</Button>
        {href && <a className="nk-btn nk-btn-default" href={href} target="_blank" rel="noreferrer"><ExternalLink size={16} />Open in {providerName}</a>}
        {actions.length > 0 && (
          <Menu label="Pull request actions" trigger={<span>Actions</span>} entries={actions.map((a) => ({ value: a.value, label: a.label }))} onSelect={(v) => setConfirm(actions.find((a) => a.value === v) ?? null)} />
        )}
      </div>
      {confirm && (
        <div role="alertdialog" aria-label="Confirm action" className="cg-glass-sm mt-3 flex flex-wrap items-center gap-2 border border-[var(--border)] p-3">
          <span className="min-w-0 flex-1">{confirm.label} {inboxItemRef(item)} on {providerName}?</span>
          <Button variant="primary" disabled={busy} onClick={() => void run()}>{busy ? 'Working' : 'Confirm'}</Button>
          <Button variant="ghost" onClick={() => setConfirm(null)}>Cancel</Button>
        </div>
      )}
      {item.labels.length > 0 && <div className="mt-3 flex flex-wrap gap-1.5">{item.labels.map((l) => <InboxLabelChip key={l.name} label={l} />)}</div>}
      {error && <p role="alert" className="mt-3 text-[var(--text-2)]">{error}</p>}
      {!details && !error && <p role="status" className="mt-3 text-[var(--text-2)]">Loading</p>}
      {details && <>
        <div className="mt-4">{body.trim()
          ? (item.provider === 'github' ? <GithubCommentBody text={body} /> : <Markdown text={body} />)
          : <p className="text-[var(--text-3)]">This item has no description.</p>}</div>
        <InboxComments item={item} comments={details.comments} onPosted={() => setNonce((n) => n + 1)} />
      </>}
    </article>
  );
}

type InboxProps = { tab: InboxTab; onTab: (t: InboxTab) => void };

// The notification variant is fixed by the URL for the life of the page, so the branch is stable.
export function InboxPage(props: InboxProps) {
  const v = notifVariant();
  if (v === 'b') return <NotificationsPage />;
  return v === 'a' ? <InboxWithAttention {...props} /> : <InboxBody {...props} />;
}

function InboxWithAttention(props: InboxProps) {
  return <InboxBody {...props} notify={useNotifications()} />;
}

function InboxBody({ tab, onTab, notify }: InboxProps & { notify?: Notify }) {
  const id = tab;
  const { list, error: listError, reload: reloadList } = useConnectors();
  const connectorSignIn = useSignIn(id, () => { void loadConnectors(true, true); setReload((n) => n + 1); });
  const seen = useInboxSeen();
  const [f, setF] = useState<InboxFilters>(() => loadInboxFilters(id));
  const [items, setItems] = useState<InboxItem[] | null>(null);
  const [selected, setSelected] = useState('');
  const vw = useViewportWidth();
  const phone = vw < BP_PHONE;
  const [error, setError] = useState('');
  const [teams, setTeams] = useState<LinearTeam[] | null>(null);
  const [teamsError, setTeamsError] = useState('');
  const [cloned, setCloned] = useState<string[]>([]);
  const [reload, setReload] = useState(0);
  const [drafts, setDrafts] = useState<InboxItem[]>([]);
  const [postedUrls, setPostedUrls] = useState<Record<string, { item: InboxItem; url: string }>>({});
  const [authNeeded, setAuthNeeded] = useState(false);

  const connector = list?.find((c) => c.id === id);
  const connected = list ? !!connector?.status.signedIn : null;
  const signedIn = connected === true;
  const installed = connector?.status.installed !== false;

  useEffect(() => {
    setF(loadInboxFilters(id));
    setItems(null);
    setSelected('');
    setError('');
    setAuthNeeded(false);
  }, [id]);

  // Queued comment drafts show on the Linear tab above the issues; a posted one stays until the tab changes.
  useEffect(() => {
    if (id !== 'linear') { setDrafts([]); return; }
    let stale = false;
    fetchLinearDrafts().then((r) => { if (!stale) setDrafts(r.items); }, () => {});
    return () => { stale = true; };
  }, [id, reload]);
  useEffect(() => setPostedUrls({}), [id]);

  const set = useCallback((patch: Partial<InboxFilters>) => setF((prev) => {
    const next = { ...prev, ...patch };
    saveInboxFilters(id, next);
    return next;
  }), [id]);

  useEffect(() => {
    if (id !== 'github' || !signedIn) return;
    githubRepos().then(setCloned, () => {});
  }, [id, signedIn]);

  useEffect(() => {
    if (id !== 'linear' || !signedIn) return;
    setTeamsError('');
    linearTeams().then(setTeams, (e) => setTeamsError(errText(e, 'Could not load Linear teams.')));
  }, [id, signedIn, reload]);

  const hiddenTeams = id === 'linear' ? seen?.hiddenLinearTeams ?? [] : [];
  const waitingTeams = id === 'linear' && hiddenTeams.length > 0 && !teams;
  const teamIds = id === 'linear' && hiddenTeams.length > 0 && teams ? teams.map((t) => t.id).filter((t) => !hiddenTeams.includes(t)) : undefined;
  const teamKey = teamIds?.join(',') ?? '';
  const fetchState = inboxFetchState(f);

  useEffect(() => {
    if (!signedIn || waitingTeams) return;
    if (teamIds && !teamIds.length) { setError(''); setItems([]); return; }
    let stale = false;
    setError('');
    setAuthNeeded(false);
    fetchInboxItems(id, { state: fetchState, mine: f.assignedToMe, teamIds }).then(
      (r) => { if (stale) return; setItems(r); setAuthNeeded(false); void seedInboxSeen(r); },
      (e) => {
        if (stale) return;
        setItems([]);
        if (inboxAuthError(e)) { setAuthNeeded(true); void loadConnectors(true, true); return; }
        setError(errText(e, 'Could not load items.'));
      },
    );
    return () => { stale = true; };
  }, [id, signedIn, waitingTeams, fetchState, f.assignedToMe, teamKey, reload]); // eslint-disable-line react-hooks/exhaustive-deps

  const filters = useMemo<InboxFilters>(() => (id === 'linear' && seen ? { ...f, hiddenLinearProjects: seen.hiddenLinearProjects } : f), [id, seen, f]);
  const shown = useMemo(() => applyInboxFilters(items ?? [], filters), [items, filters]);
  // On the phone nothing opens until it is picked, so an unread item is not marked seen behind the list.
  const draftRows = useMemo(() => [...drafts, ...Object.values(postedUrls).map((p) => p.item).filter((p) => !drafts.some((d) => d.id === p.id))], [drafts, postedUrls]);
  const isDraft = (i: InboxItem) => i.kind === 'draft';
  const current = [...draftRows, ...shown].find((i) => inboxKey(i) === selected) ?? (phone ? undefined : draftRows[0] ?? shown[0]);
  const currentUnseen = current ? isInboxItemUnseen(seen, current) : false;

  useEffect(() => { if (current && !isDraft(current) && currentUnseen) void markInboxSeen([current]); }, [current, currentUnseen]);

  const shownError = error || (waitingTeams ? teamsError : '');
  // Mail and meetings get their own columns; the phone keeps the one list.
  const day = vw >= BP_DAY && !phone && !authNeeded && connected !== false && !shownError && !(!list && listError) && !!items?.some((i) => i.mail || i.meeting);
  const name = PROVIDER_NAMES[id] ?? connector?.name ?? id;

  const signInLabel = id === 'github' ? 'Sign in to GitHub' : `Sign in to ${name}`;
  let body;
  // A connector that needs a key or admin settings first says how to connect; its Sign in would only fail.
  if (!authNeeded && connected === false && connector?.status.configured === false) {
    body = (
      <div className="flex flex-col items-start gap-2 p-3">
        <p className="text-[var(--text-2)]">{connector.status.detail}</p>
        <Button onClick={openInboxSettings}>Open Settings</Button>
      </div>
    );
  } else if (authNeeded || (connected === false && installed)) {
    body = (
      <div className="flex flex-col gap-2 p-3">
        <p className="text-[var(--text-2)]">{signInLabel} to load items.</p>
        <SignInPanel label={signInLabel} className="nk-btn nk-btn-primary" phase={connectorSignIn.phase} error={connectorSignIn.error} prompt={connectorSignIn.prompt} onClick={() => void connectorSignIn.start()} disabled={!installed || !!connector?.status.pending} title={installed ? signInLabel : `Install ${name} first`} />
      </div>
    );
  } else if (connected === false) body = <p className="p-3 text-[var(--text-2)]">{name} is not connected. Use Add connector to set it up.</p>;
  else if (!list && listError) body = <p role="alert" className="min-w-0 p-3 text-[var(--text-2)] [overflow-wrap:anywhere]">{listError}</p>;
  else if (shownError) body = <p role="alert" className="min-w-0 p-3 text-[var(--text-2)] [overflow-wrap:anywhere]">{shownError} <Button onClick={() => setReload((n) => n + 1)}>Retry</Button></p>;
  else if (!items) body = <p role="status" className="p-3 text-[var(--text-2)]">Loading</p>;
  else if (!shown.length) body = <p className="p-3 text-[var(--text-2)]">No matching items.</p>;
  else body = shown.map((i) => <InboxMiniCard key={inboxKey(i)} item={i} active={current ? inboxKey(i) === inboxKey(current) : false} unseen={isInboxItemUnseen(seen, i)} onSelect={() => setSelected(inboxKey(i))} />);
  const draftCards = draftRows.map((d) => <DraftCard key={inboxKey(d)} item={d} active={current ? inboxKey(d) === inboxKey(current) : false} posted={postedUrls[d.id]?.url} onSelect={() => setSelected(inboxKey(d))} />);

  // Five labelled tabs overflow the list panel, so only the open tab keeps its name; the others show their logo and name it on hover.
  const attention = notify ? attentionCount(notify.list) : 0;
  const tabs = useMemo(() => [
    ...(notify ? [{ value: 'attention', label: attention ? `Attention ${attention}` : 'Attention', iconOnly: false, icon: ({ size }: { size?: number }) => <Bell size={size} aria-hidden /> }] : []),
    ...[{ id: 'github', name: 'GitHub' }, { id: 'linear', name: 'Linear' }, ...inboxConnectors(list)]
      .map((c) => ({ value: c.id, label: c.name, iconOnly: c.id !== id, icon: ({ size }: { size?: number }) => <ConnectorIcon id={c.id} icon="" size={size} /> })),
  ], [list, id, notify, attention]);
  const source = <>
    <Segmented label="Inbox source" value={id} onChange={onTab} options={tabs} />
    <InboxConnectMenu />
  </>;
  const search = (
    <div role="search" className="flex min-w-0 flex-1 items-center gap-1">
      <div className="relative min-w-0 flex-1">
        <Search size={14} aria-hidden className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2 text-[var(--text-3)]" />
        <input type="search" aria-label="Filter inbox" placeholder="Filter inbox" className="st-input w-full !pl-8" value={f.search} onChange={(e) => set({ search: e.target.value })} />
      </div>
      <InboxFiltersMenu provider={id} f={filters} set={set} items={items ?? []} teams={teams ?? []} hiddenTeams={hiddenTeams} active={hasActiveInboxFilters(filters, id, hiddenTeams)} cloned={cloned} />
      <IconButton icon={CheckCheck} label="Mark all read" onClick={() => void markInboxSeen(shown)} />
      <IconButton icon={RefreshCw} label="Refresh" onClick={() => { if (!list) void reloadList(); setReload((n) => n + 1); }} />
    </div>
  );
  const reading = (
    <Panel glass padded={false} className="ib-read min-w-0 flex-1">
      <button type="button" className="ib-back pv-ghost" onClick={() => setSelected('')}><ChevronLeft size={16} aria-hidden />Inbox</button>
      {current && isDraft(current)
        ? (postedUrls[current.id]
          ? <PostedPane key={inboxKey(current)} item={current} url={postedUrls[current.id].url} />
          : <DraftPane key={inboxKey(current)} item={current} onChanged={() => setReload((n) => n + 1)} onPosted={(url) => setPostedUrls((m) => ({ ...m, [current.id]: { item: current, url } }))} />)
        : current
        ? <Detail key={inboxKey(current)} item={current} onChanged={() => setReload((n) => n + 1)} />
        : <div className="grid h-full place-items-center text-[var(--text-2)]">Pick an item to read it.</div>}
    </Panel>
  );

  if (notify && id === 'attention') return <AttentionTab source={source} notify={notify} />;

  if (day) return (
    <main id="main" tabIndex={-1} aria-label="Inbox" className="relative isolate flex h-full flex-col p-[var(--space-6)]">
      <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader title="Inbox" />
      <div className="flex flex-wrap items-center gap-2 pb-4">{source}<div className="ml-auto flex w-96 max-w-full">{search}</div></div>
      <div className="grid min-h-0 flex-1 gap-4 [grid-template-columns:minmax(18rem,24rem)_minmax(20rem,26rem)_minmax(0,1fr)]">
        <DayView items={shown} selected={current ? inboxKey(current) : ''} seen={(i) => isInboxItemUnseen(seen, i)} onSelect={setSelected} onNewDay={() => setReload((n) => n + 1)} />
        {reading}
      </div>
    </main>
  );

  return (
    <main id="main" tabIndex={-1} aria-label="Inbox" className="relative isolate flex h-full flex-col p-[var(--space-6)]">
      <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <PageHeader title="Inbox" />
      <div className="ib-split flex min-h-0 flex-1 gap-4" data-reading={current && (!phone || selected) ? '' : undefined}>
        <Panel glass padded={false} className="ib-list flex w-96 shrink-0 flex-col">
          <div className="flex flex-col gap-2 p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">{source}</div>
            {search}
          </div>
          <div aria-label={`${name} items`} className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{draftCards}{body}</div>
        </Panel>
        {reading}
      </div>
    </main>
  );
}
