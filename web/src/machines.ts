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

let seq = 0;
let retryDelay = 1000;
let retryTimer: ReturnType<typeof setTimeout> | undefined;

/**
 * Refetches /api/setup. A 404 (server without the endpoint) counts as set up so the app is never blocked.
 * Any other failure, such as the server still starting, keeps the current state and retries after 1, 2, 4, 8, then every 10 s.
 */
export function reload(): Promise<void> {
  clearTimeout(retryTimer);
  const id = ++seq;
  return loading = fetch('api/setup')
    .then(async r => {
      if (r.status === 404) return id === seq ? setMachines({ ...state, setupDone: true }) : undefined;
      if (!r.ok) throw new Error(`Setup: ${r.status}`);
      const setup = await r.json();
      if (id === seq) setMachines(setup);
    })
    .then(() => { if (id === seq) retryDelay = 1000; }, () => {
      if (id !== seq) return;
      retryTimer = setTimeout(() => void reload(), retryDelay);
      retryDelay = Math.min(retryDelay * 2, 10_000);
    });
}

export function subscribe(fn: () => void) {
  listeners.add(fn);
  if (!loading) void reload();
  return () => { listeners.delete(fn); };
}

export function machinesState(): MachinesState {
  return state;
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
