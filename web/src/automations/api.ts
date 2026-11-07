import { useEffect, useState } from 'react';
import { call } from '../settings/ui';
import { normalize, toPayload, type Automation, type Draft, type Run } from './model';

type Result<T> = { ok: boolean; error?: string; data: T | null };
const out = <T,>(r: { ok: boolean; error?: string }, data: T | null): Result<T> => ({ ok: r.ok, error: r.error, data });

export async function listAutomations() {
  const r = await call<{ automations: unknown[]; max: number; events?: { github: string[]; linear: string[] }; timeZone?: string }>('api/automations');
  return out(r, r.ok && r.data ? { ...r.data, automations: r.data.automations.map(normalize) } : null);
}
export async function saveAutomation(d: Draft) {
  const r = await call<unknown>(d.id ? `api/automations/${d.id}` : 'api/automations', d.id ? 'PATCH' : 'POST', toPayload(d));
  return out<Automation>(r, r.ok && r.data ? normalize(r.data) : null);
}
export const setEnabled = (id: string, on: boolean) => call(`api/automations/${id}`, 'PATCH', { enabled: on });
export const deleteAutomation = (id: string) => call(`api/automations/${id}`, 'DELETE');
export const runNow = (id: string) => call<Run>(`api/automations/${id}/run`, 'POST');
export const listRuns = (id: string) => call<{ runs: Run[] }>(`api/automations/${id}/runs`);
export const listAllRuns = (limit = 50) => call<{ runs: Run[] }>(`api/automation-runs?limit=${limit}`);
export const cancelRun = (runId: string) => call(`api/automation-runs/${runId}/cancel`, 'POST');

export interface RemoteAgents {
  account: { email: string | null; expected: string | null; configDir: string | null; ok: boolean; error: string | null };
  environment: string | null;
  agents: { id: string; name: string; cwd: string; model: string; effort: string; lastRun: { account: string; startedAt: string; url: string | null } | null }[];
}
export const listRemoteAgents = () => call<RemoteAgents>('api/remote-agents');
export const startRemoteAgent = (id: string) => call(`api/remote-agents/${id}/start`, 'POST', {});

/** The automation list, refreshed every 30 s while mounted. */
export function useAutomationList() {
  const [list, setList] = useState<Automation[]>([]);
  useEffect(() => {
    const load = () => void listAutomations().then((r) => r.data && setList(r.data.automations));
    load();
    const t = setInterval(load, 30_000);
    return () => clearInterval(t);
  }, []);
  return list;
}
