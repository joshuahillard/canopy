import { useSyncExternalStore } from 'react';
import { call } from '../settings/ui';
import { createPollStore } from '../canopies/polled';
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

export type AutomationsData = NonNullable<Awaited<ReturnType<typeof listAutomations>>['data']>;

/** One poll of /api/automations for the whole app. It reloads when a Canopy or an automation changes. */
export const automationsStore = createPollStore<AutomationsData>(listAutomations, 15_000, {
  setInterval: (f, ms) => setInterval(f, ms),
  clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
  on: (f) => {
    window.addEventListener('canopies-changed', f);
    window.addEventListener('automations-changed', f);
    return () => { window.removeEventListener('canopies-changed', f); window.removeEventListener('automations-changed', f); };
  },
});

/** Reads the shared list; null until the first load. A failed refresh keeps the last list. */
export const useAutomations = () => useSyncExternalStore(automationsStore.subscribe, automationsStore.get, () => null);
/** Tells every reader to reload now (after a save, pause, run or delete). */
export const reloadAutomations = () => window.dispatchEvent(new Event('automations-changed'));

