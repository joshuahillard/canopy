// Connector fetchers: GET /api/connectors, sign in and out, hook repair.
import { useEffect, useSyncExternalStore } from 'react';
import type { GithubPrAction, InboxDetails, InboxItem, InboxProvider, InboxSeenState, LinearTeam } from './inboxModel';

export interface ConnectorField { key: string; label: string; type: 'text' | 'secret' }
export interface ConnectorStatus { installed: boolean; signedIn: boolean; detail: string; pending?: boolean; error?: string; prompt?: { code?: string; url: string } | null }
export interface ConnectorAccount { id: string; name: string; default: boolean; status: ConnectorStatus }
export interface Connector {
  id: string;
  name: string;
  icon: string;
  group: string;
  auth: 'cli-login' | 'token' | 'oauth';
  fields: ConnectorField[];
  status: ConnectorStatus;
  /** The default account first. Claude and Codex can hold more than one (multiAccount). */
  accounts: ConnectorAccount[];
  multiAccount: boolean;
  /** Each device signs in on its own; this status is for the device asking. */
  perDevice?: boolean;
  actions: { name: string; kind: 'read' | 'write'; label: string }[];
  /** Set when the connector feeds the Inbox. `action` names the list action (default 'inbox'). */
  inbox?: { action?: string; label?: string } | boolean;
  /** Name of the item details action (default 'details'). */
  details?: string | boolean | { action?: string };
  events?: { name: string; label: string }[];
}

import { request } from '../request.ts';
import { setConnectorTriggers } from '../automations/model.ts';

export const getConnectors = async (refresh = false, signal?: AbortSignal) => {
  const list = await request<Connector[]>(`/api/connectors${refresh ? '?refresh=1' : ''}`, { signal });
  if (!Array.isArray(list)) throw new Error('Connectors are not available on this server.');
  return list;
};
const send = <T,>(method: string, url: string, body: unknown = {}) =>
  request<T>(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const signInConnector = (id: string, values: Record<string, string> = {}) => refreshAfter(send<{ pending: boolean }>('POST', `/api/connectors/${id}/signin`, values));
export const signOutConnector = (id: string, account?: string) => refreshAfter(send<{ ok: boolean }>('POST', `/api/connectors/${id}/signout`, { account }));
export const addAccount = (id: string, name: string) => refreshAfter(send<{ id: string; name: string }>('POST', `/api/connectors/${id}/accounts`, { name }));
export const renameAccount = (id: string, account: string, name: string) => refreshAfter(send<{ ok: boolean }>('PATCH', `/api/connectors/${id}/accounts/${encodeURIComponent(account)}`, { name }));
export const removeAccount = (id: string, account: string) => refreshAfter(send<{ ok: boolean }>('DELETE', `/api/connectors/${id}/accounts/${encodeURIComponent(account)}`));
export const runAction = <T,>(id: string, name: string, body: Record<string, unknown> = {}) => send<T>('POST', `/api/connectors/${id}/actions/${name}`, body);
export const repairHooks = () => request<{ ok: boolean; changed?: string[] }>('/api/setup/hooks/repair', { method: 'POST' });

/** One status line: the CLI's own "Signed in as ..." detail when it has one, else the state and the detail when it adds something. A CLI with no status command shows as Installed. */
export const statusText = (s: ConnectorStatus) => {
  const state = s.pending ? 'Signing in' : !s.installed ? 'Not installed' : s.signedIn ? 'Signed in' : /unknown/i.test(s.detail) ? 'Installed' : 'Not signed in';
  if (s.signedIn && !s.pending && /^signed in/i.test(s.detail)) return s.detail;
  return s.detail && s.detail.toLowerCase() !== state.toLowerCase() ? `${state} · ${s.detail}` : state;
};

/** Accounts for one engine's CLI, default first. Empty until the list loads. */
export function useAccounts(engine: string) {
  const { list } = useConnectors();
  return list?.find((c) => c.id === engine)?.accounts ?? [];
}

let store: { list: Connector[] | null; error: string } = { list: null, error: '' };
let inflight: Promise<void> | null = null;
const storeSubs = new Set<() => void>();
const setStore = (next: typeof store) => { store = next; if (next.list) setConnectorTriggers(next.list); storeSubs.forEach((f) => f()); };
export const connectorStore = () => store;
const subscribeStore = (f: () => void) => { storeSubs.add(f); return () => { storeSubs.delete(f); }; };

/** Loads the shared connector list. One request runs at a time; every hook sees the result. */
let loadGen = 0;
export function loadConnectors(refresh = false, force = false): Promise<void> {
  if (inflight && !force) return inflight;
  const gen = ++loadGen;
  const p: Promise<void> = getConnectors(refresh)
    .then((list) => { if (gen === loadGen) setStore({ list, error: '' }); }, (e) => { if (gen === loadGen) setStore({ ...store, error: e instanceof Error ? e.message : 'Could not load connectors.' }); })
    .finally(() => { if (inflight === p) inflight = null; });
  inflight = p;
  return p;
}
const refreshAfter = <T,>(p: Promise<T>) => p.then(async (r) => { await loadConnectors(true, true); return r; });

/** Shared by every caller; polls every 2 s while any connector is pending. */
export function useConnectors() {
  const { list, error } = useSyncExternalStore(subscribeStore, () => store);
  useEffect(() => { if (!store.list) void loadConnectors(); }, []);
  const anyPending = !!list?.some((c) => c.accounts.some((a) => a.status.pending));
  useEffect(() => {
    if (!anyPending) return;
    const t = setInterval(() => void loadConnectors(), 2000);
    return () => clearInterval(t);
  }, [anyPending]);
  return { list, error, reload: loadConnectors };
}

// Inbox (work items): GitHub PRs and issues, Linear issues. Shapes in inboxModel.ts.
export const inboxAuthError = (e: unknown) => typeof (e as { status?: number }).status === 'number' && (e as { status: number }).status === 401;

const BUILT_IN = (id: string) => id === 'github' || id === 'linear';
const connectorNamed = (id: string) => store.list?.find((c) => c.id === id);
const actionOf = (v: Connector['inbox'] | Connector['details'], fallback: string) => (typeof v === 'string' ? v : typeof v === 'object' && v.action) || fallback;
/** Connectors whose items show in the Inbox, besides GitHub and Linear, in list order. */
export const inboxConnectors = (list: Connector[] | null | undefined) => (list ?? []).filter((c) => c.inbox && !BUILT_IN(c.id));

export const fetchInboxItems = async (provider: InboxProvider, opts: { state: 'open' | 'all'; mine?: boolean; teamIds?: string[] }): Promise<InboxItem[]> => {
  if (!BUILT_IN(provider)) {
    const r = await runAction<{ items?: InboxItem[] }>(provider, actionOf(connectorNamed(provider)?.inbox, 'inbox'), { state: opts.state, mine: !!opts.mine });
    return (r.items ?? []).map((i) => ({ ...i, provider }));
  }
  const r = await runAction<{ items?: InboxItem[]; issues?: InboxItem[] }>(provider, provider === 'github' ? 'items' : 'issues', opts);
  return (provider === 'github' ? r.items : r.issues) ?? [];
};
export const fetchInboxDetails = (item: InboxItem) =>
  runAction<InboxDetails>(item.provider, BUILT_IN(item.provider) ? 'details' : actionOf(connectorNamed(item.provider)?.details, 'details'), item.provider === 'github' ? { kind: item.kind, repo: item.repo, number: item.number } : { id: item.id });
export const githubPrAction = (item: InboxItem, action: GithubPrAction) =>
  runAction<{ ok: boolean }>('github', 'prAction', { repo: item.repo, number: item.number, action, confirm: true });
export const githubRepos = async () => (await runAction<{ repos?: string[] }>('github', 'repos')).repos ?? [];
export const linearTeams = async () => (await runAction<{ teams?: LinearTeam[] }>('linear', 'teams')).teams ?? [];
export const getInboxSeen = () => request<InboxSeenState>('/api/connectors/inbox-seen');
export const postInboxSeen = (body: { seed?: Record<string, number>; seen?: Record<string, number>; hiddenLinearTeams?: string[]; hiddenLinearProjects?: string[] }) =>
  send<InboxSeenState>('POST', '/api/connectors/inbox-seen', body);
