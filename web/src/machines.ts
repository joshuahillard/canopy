import { useSyncExternalStore } from 'react';

/** One machine from canopy.json (GET /api/setup). `name` is the host key events carry. */
export interface Machine { name: string; label: string; local: boolean; ip?: string; ssh?: string }
export interface Setup { user: string; setupDone: boolean; machines: Machine[] }
export interface MachinesState extends Setup { local: Machine | null; loaded: boolean; reload: () => Promise<void> }

const PALETTE = ['var(--main)', 'var(--stream)', 'var(--model-codex)', 'var(--model-haiku)', 'var(--model-sonnet)'];
const listeners = new Set<() => void>();
let state: MachinesState = { user: '', setupDone: false, machines: [], local: null, loaded: false, reload };
let loading: Promise<void> | null = null;
let order: string[] = [];

export function setMachines(setup: Setup): void {
  const local = setup.machines.find(m => m.local) ?? null;
  state = { ...setup, local, loaded: true, reload };
  order = setup.machines.map(m => m.name).sort((a, b) => Number(b === local?.name) - Number(a === local?.name));
  listeners.forEach(fn => fn());
}

/** Refetches /api/setup. A server without the endpoint is treated as set up so the app is never blocked. */
export function reload(): Promise<void> {
  return loading = fetch('api/setup')
    .then(r => (r.ok ? r.json() : Promise.reject(new Error(`Setup: ${r.status}`))))
    .then(setMachines, () => setMachines({ ...state, setupDone: true }));
}

function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!loading) void reload();
  return () => { listeners.delete(fn); };
}

export function useMachines(): MachinesState {
  return useSyncExternalStore(subscribe, () => state);
}

/** Host names, local machine first, then config order. Same array until the config changes. */
export function hostNames(): string[] {
  return order;
}

export function localHost(): string {
  return state.local?.name ?? state.machines[0]?.name ?? 'LOCAL';
}

export function hostLabel(name: string): string {
  return state.machines.find(m => m.name === name)?.label || name;
}

export function hostColor(name: string): string {
  const i = order.indexOf(name);
  return i < 0 ? 'var(--text-3)' : PALETTE[i % PALETTE.length];
}
