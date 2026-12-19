import { useEffect, useState } from 'react';
import { call } from '../settings/ui';
import { normalize, toPayload, type Automation, type Draft, type Run } from './model';

const base = 'api/automations';
const at = (id: string) => `${base}/${encodeURIComponent(id)}`;

export async function listAutomations() {
  const r = await call<{ automations: unknown[]; max: number; events?: Record<string, string[]>; timeZone?: string }>(base);
  return { ...r, data: r.data && { ...r.data, automations: r.data.automations.map(normalize) } };
}

export async function saveAutomation(draft: Draft) {
  const r = await call<unknown>(draft.id ? at(draft.id) : base, draft.id ? 'PATCH' : 'POST', toPayload(draft));
  return { ...r, data: r.data ? normalize(r.data) : null };
}

export const setEnabled = (id: string, on: boolean) => call<unknown>(at(id), 'PATCH', { enabled: on });
export const deleteAutomation = (id: string) => call<{ ok: boolean }>(at(id), 'DELETE');
export const runNow = (id: string) => call<Run>(`${at(id)}/run`, 'POST');
export const listRuns = (id: string) => call<{ runs: Run[] }>(`${at(id)}/runs`);
export const listAllRuns = (limit = 50) => call<{ runs: Run[] }>(`api/automation-runs?limit=${limit}`);
export const cancelRun = (runId: string) => call<Run>(`api/automation-runs/${encodeURIComponent(runId)}/cancel`, 'POST');

export interface RemoteAgents {
  account: { email: string | null; expected: string | null; configDir: string | null; signedIn: boolean | null; ok: boolean; error: string | null };
  environment: string | null;
  agents: { id: string; name: string; cwd: string; model: string; effort: string; lastRun: { account: string; startedAt: string; url: string | null } | null }[];
}
export const listRemoteAgents = () => call<RemoteAgents>('api/remote-agents');
export const startRemoteAgent = (id: string) => call<unknown>(`api/remote-agents/${encodeURIComponent(id)}/start`, 'POST', {});

/** The automation list, refreshed every 30 seconds. A failed refresh keeps the last list. */
export function useAutomationList(): Automation[] {
  const [list, setList] = useState<Automation[]>([]);
  useEffect(() => {
    let live = true;
    const load = async () => {
      const r = await listAutomations();
      if (live && r.data) setList(r.data.automations);
    };
    void load();
    const timer = setInterval(load, 30_000);
    return () => { live = false; clearInterval(timer); };
  }, []);
  return list;
}
