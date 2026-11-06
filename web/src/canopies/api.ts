import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react';
import { call } from '../settings/ui';
import { ownerOf, type Automation, type Run } from '../automations/model';
import { useProjects } from '../projects/projects';
import { createPollStore, latestToken } from './polled';

export interface CanopySummary { id: string; name: string; job: string | null; color: string | null; busy: boolean; nextRun: string | null; chatId: string | null; cwd?: string; projects?: string[] }
export interface CanopyEvent { seq?: number; ts?: string; type: string; text?: string; from?: string }
export interface RunCard { kind?: "season" | "run"; sessionId: string; title: string; startedAt: string; resultLine: string; url?: string }
export interface CanopyChat { chatId: string | null; events: CanopyEvent[]; runs: RunCard[] }

export const sendCanopyMessage = (id: string, text: string) => call(`api/canopies/${encodeURIComponent(id)}/message`, 'POST', { text });
export const getRoots = (id: string) => call<{ text: string }>(`api/canopies/${encodeURIComponent(id)}/roots`);
export const putRoots = (id: string, text: string) => call(`api/canopies/${encodeURIComponent(id)}/roots`, 'PUT', { text });
export const getMemory = (id: string) => call<{ files: { path: string; text: string | null }[] }>(`api/canopies/${encodeURIComponent(id)}/memory`);
export const putMemory = (id: string, path: string, text: string) => call(`api/canopies/${encodeURIComponent(id)}/memory`, 'PUT', { path, text });
export interface CanopyDetail { id: string; name: string; color: string | null; job: string | null; model: string; effort: string; chatId: string | null; archived: string[]; projects?: string[]; cwd?: string }
export const putCanopy = (id: string, body: Partial<Pick<CanopyDetail, 'name' | 'color' | 'model' | 'effort' | 'projects'>>) => call<CanopyDetail>(`api/canopies/${encodeURIComponent(id)}`, 'PUT', body);
export const resetCanopyChat = (id: string) => call<{ chatId: string; archived: string[] }>(`api/canopies/${encodeURIComponent(id)}/reset`, 'POST');
export type Habit = Automation;
export const habitRuns = (id: string) => call<{ runs: Run[] }>(`api/automations/${encodeURIComponent(id)}/runs`);
export const runHabit = (id: string) => call(`api/automations/${encodeURIComponent(id)}/run`, 'POST');
export const setHabitEnabled = (id: string, enabled: boolean) => call(`api/automations/${encodeURIComponent(id)}`, 'PATCH', { enabled });
export const setHabitPrompt = (id: string, prompt: string) => call(`api/automations/${encodeURIComponent(id)}`, 'PATCH', { prompt });
export const removeHabit = (id: string) => call(`api/automations/${encodeURIComponent(id)}`, 'DELETE');
export const createHabit = (body: Record<string, unknown>) => call<Habit>('api/automations', 'POST', body);
/** Tells every polled Canopy view to reload now (after a setting changes). */
export const canopiesChanged = () => window.dispatchEvent(new Event('canopies-changed'));

export const dispatchCanopy = (id: string, to: string, task: string) => call(`api/canopies/${encodeURIComponent(id)}/dispatch`, 'POST', { to, task });

/** Polls a Canopy endpoint; `reload` fetches now. A response for an older key or an older request is dropped. */
function usePolled<T>(load: () => Promise<{ ok: boolean; data: T | null }>, key: string, every: number) {
  const [data, setData] = useState<T | null>(null);
  const token = useRef(latestToken()).current;
  const reload = useCallback(async () => {
    const t = token.next();
    const r = await load();
    if (token.isCurrent(t) && r.ok && r.data) setData(r.data);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    setData(null); void reload();
    const t = setInterval(reload, every);
    window.addEventListener('canopies-changed', reload);
    return () => { token.invalidate(); clearInterval(t); window.removeEventListener('canopies-changed', reload); };
  }, [reload, every]); // eslint-disable-line react-hooks/exhaustive-deps
  return [data, reload] as const;
}
/** The Canopy list is polled once for the whole app; every caller reads the same data. */
const listStore = createPollStore(() => call<{ canopies: CanopySummary[] }>('api/canopies'), 10_000, {
  setInterval: (f, ms) => setInterval(f, ms),
  clearInterval: (t) => clearInterval(t as ReturnType<typeof setInterval>),
  on: (f) => { window.addEventListener('canopies-changed', f); return () => window.removeEventListener('canopies-changed', f); },
});
export const useCanopies = () => [useSyncExternalStore(listStore.subscribe, listStore.get, () => null), listStore.reload] as const;
export const useCanopyDetail = (id: string) => usePolled(() => call<CanopyDetail>(`api/canopies/${encodeURIComponent(id)}`), id, 30_000);
/** The automations this Canopy owns: by their `canopy` field, else by the folder they run in. */
export function useHabits(id: string) {
  const [list] = useCanopies();
  const canopies = list?.canopies;
  const { projects } = useProjects();
  const owner = useRef({ canopies, projects });
  owner.current = { canopies, projects };
  const folderOf = (pid: string) => owner.current.projects.find((p) => p.id === pid)?.folder ?? undefined;
  return usePolled(async () => {
    const r = await call<{ automations: Habit[] }>('api/automations');
    return { ...r, data: r.data ? r.data.automations.filter((h) => ownerOf(h, owner.current.canopies ?? [], folderOf) === id) : null };
  }, `habits-${id}-${canopies ? 'ready' : 'wait'}`, 10_000);
}
export const useCanopyChat = (id: string) => usePolled(() => call<CanopyChat>(`api/canopies/${encodeURIComponent(id)}/chat`), id, 5_000);

/** "7:00 tomorrow", "Fri 9:00", "7:00" for today. */
export function nextLabel(iso: string | null, now = Date.now()): string | null {
  const t = iso ? Date.parse(iso) : NaN;
  if (Number.isNaN(t)) return null;
  const clock = new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const day = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
  const diff = Math.round((day(t) - day(now)) / 86_400_000);
  if (t - now < 3_600_000 && t >= now) return `in ${Math.max(1, Math.round((t - now) / 60_000))} min`;
  if (diff <= 0) return clock;
  if (diff === 1) return `${clock} tomorrow`;
  if (diff < 7) return `${new Date(t).toLocaleDateString('en-US', { weekday: 'short' })} ${clock}`;
  return `${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${clock}`;
}

export function whenLabel(iso: string, now = Date.now()): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return '';
  const clock = new Date(t).toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
  const diff = Math.round((new Date(now).setHours(0, 0, 0, 0) - new Date(t).setHours(0, 0, 0, 0)) / 86_400_000);
  if (diff === 0) return `today ${clock}`;
  if (diff === 1) return `yesterday ${clock}`;
  return `${new Date(t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${clock}`;
}
