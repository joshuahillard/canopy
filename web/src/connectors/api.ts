// Connector fetchers: GET /api/connectors, sign in and out, hook repair.
import { useCallback, useEffect, useState } from 'react';

export interface ConnectorField { key: string; label: string; type: 'text' | 'secret' }
export interface ConnectorStatus { installed: boolean; signedIn: boolean; detail: string; pending?: boolean; error?: string; prompt?: { code: string; url: string } | null }
export interface Connector {
  id: string;
  name: string;
  icon: string;
  group: string;
  auth: 'cli-login' | 'token' | 'oauth';
  fields: ConnectorField[];
  status: ConnectorStatus;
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
export const signInConnector = (id: string, values: Record<string, string> = {}) =>
  request<{ pending: boolean }>(`/api/connectors/${id}/signin`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(values) });
export const signOutConnector = (id: string) => request<{ ok: boolean }>(`/api/connectors/${id}/signout`, { method: 'POST' });
export const repairHooks = () => request<{ ok: boolean; changed: boolean }>('/api/setup/hooks/repair', { method: 'POST' });

/** One status line: the state, then the CLI's detail when it adds something. A CLI with no status command shows as Installed. */
export const statusText = (s: ConnectorStatus) => {
  const state = s.pending ? 'Signing in' : !s.installed ? 'Not installed' : s.signedIn ? 'Signed in' : /unknown/i.test(s.detail) ? 'Installed' : 'Not signed in';
  return s.detail && s.detail.toLowerCase() !== state.toLowerCase() ? `${state} · ${s.detail}` : state;
};

/** Loads the connector list; polls every 2 s while any connector is pending. */
export function useConnectors() {
  const [list, setList] = useState<Connector[] | null>(null);
  const [error, setError] = useState('');
  const load = useCallback(async (refresh = false) => {
    try { setList(await getConnectors(refresh)); setError(''); }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not load connectors.'); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  const anyPending = !!list?.some((c) => c.status.pending);
  useEffect(() => {
    if (!anyPending) return;
    const t = setInterval(() => void load(), 2000);
    return () => clearInterval(t);
  }, [anyPending, load]);
  return { list, error, reload: load };
}
