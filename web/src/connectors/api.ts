// Connector fetchers: GET /api/connectors, sign in and out, hook repair.
import { useCallback, useEffect, useState } from 'react';

export interface ConnectorField { key: string; label: string; type: 'text' | 'secret' }
export interface ConnectorStatus { installed: boolean; signedIn: boolean; detail: string; pending?: boolean; error?: string; prompt?: { code: string; url: string } | null }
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
}

async function request<T>(url: string, init?: RequestInit): Promise<T> {
  const r = await fetch(url, init);
  const body = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error((body as { error?: string }).error ?? `Request failed (${r.status})`);
  return body as T;
}

export const getConnectors = async (refresh = false, signal?: AbortSignal) => {
  const list = await request<Connector[]>(`/api/connectors${refresh ? '?refresh=1' : ''}`, { signal });
  if (!Array.isArray(list)) throw new Error('Connectors are not available on this server.');
  return list;
};
const send = <T,>(method: string, url: string, body: unknown = {}) =>
  request<T>(url, { method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
export const signInConnector = (id: string, values: Record<string, string> = {}) => send<{ pending: boolean }>('POST', `/api/connectors/${id}/signin`, values);
export const signOutConnector = (id: string, account?: string) => send<{ ok: boolean }>('POST', `/api/connectors/${id}/signout`, { account });
export const addAccount = (id: string, name: string) => send<{ id: string; name: string }>('POST', `/api/connectors/${id}/accounts`, { name });
export const renameAccount = (id: string, account: string, name: string) => send<{ ok: boolean }>('PATCH', `/api/connectors/${id}/accounts/${encodeURIComponent(account)}`, { name });
export const removeAccount = (id: string, account: string) => send<{ ok: boolean }>('DELETE', `/api/connectors/${id}/accounts/${encodeURIComponent(account)}`);
export const runAction = <T,>(id: string, name: string, body: Record<string, unknown> = {}) => send<T>('POST', `/api/connectors/${id}/actions/${name}`, body);
export const repairHooks = () => request<{ ok: boolean; changed: boolean }>('/api/setup/hooks/repair', { method: 'POST' });

/** One status line: the state, then the CLI's detail when it adds something. A CLI with no status command shows as Installed. */
export const statusText = (s: ConnectorStatus) => {
  const state = s.pending ? 'Signing in' : !s.installed ? 'Not installed' : s.signedIn ? 'Signed in' : /unknown/i.test(s.detail) ? 'Installed' : 'Not signed in';
  return s.detail && s.detail.toLowerCase() !== state.toLowerCase() ? `${state} · ${s.detail}` : state;
};

/** Accounts for one engine's CLI, default first. Empty until the list loads. */
export function useAccounts(engine: string) {
  const { list } = useConnectors();
  return list?.find((c) => c.id === engine)?.accounts ?? [];
}

/** Loads the connector list; polls every 2 s while any connector is pending. */
export function useConnectors() {
  const [list, setList] = useState<Connector[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (refresh = false) => {
    try { setList(await getConnectors(refresh)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load connectors.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const anyPending = !!list?.some((c) => c.accounts.some((a) => a.status.pending));
  useEffect(() => {
    if (!anyPending) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [anyPending, load]);
  return { list, error, reload: load };
}
