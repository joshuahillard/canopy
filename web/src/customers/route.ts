import { useSyncExternalStore } from 'react';

/** Customers page open state. The URL is ?view=customers, plus &account=<folder> when one account is picked.
 * Owned by the Foreman lane; the shell lane only calls openCustomers, closeCustomers and useCustomersRoute. */
interface CustomersRoute { open: boolean; account: string | null }

const read = (prev?: CustomersRoute): CustomersRoute => {
  const p = new URLSearchParams(location.search);
  const view = p.get('view');
  return { open: view === 'customers' || (view === 'settings' && !!prev?.open), account: p.get('account') ?? prev?.account ?? null };
};
let route: CustomersRoute = typeof window === 'undefined' ? { open: false, account: null } : read();
const subs = new Set<() => void>();
const emit = () => subs.forEach((f) => f());
const url = () => `?view=customers${route.account ? `&account=${encodeURIComponent(route.account)}` : ''}`;

if (typeof window !== 'undefined') window.addEventListener('popstate', () => { route = read(route); emit(); });

export function openCustomers(account?: string | null) {
  route = { open: true, account: account === undefined ? route.account : account };
  if (location.search !== url()) history.pushState(null, '', url());
  emit();
}

/** Called by app navigation. The caller owns the URL. */
export function closeCustomers() {
  if (!route.open) return;
  route = { ...route, open: false };
  emit();
}

/** After the app writes a settings-only URL change, put ?view=customers back while the page is open. */
export function keepCustomersUrl() {
  if (route.open && location.search !== url()) history.replaceState(null, '', url());
}

const subscribe = (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; };
export function useCustomersRoute(): CustomersRoute {
  return useSyncExternalStore(subscribe, () => route);
}
