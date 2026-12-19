const RECENT_MS = 15 * 60_000;

/** This PC and machines that pass the SSH probe are up. A machine without SSH is never probed, so a hook event in the last 15 minutes counts. */
export function machineUp(m: { local: boolean; ssh?: string }, probeOk: boolean, lastEvent: string | null, now = Date.now()): boolean {
  if (m.local || probeOk) return true;
  return !m.ssh && !!lastEvent && now - Date.parse(lastEvent) < RECENT_MS;
}

/** The repair script returns the list of hook entries it changed; an empty list means nothing needed fixing. */
export const hooksMessage = (r: { ok: boolean; changed?: string[] }) =>
  !r.ok ? 'Hook repair failed.' : r.changed?.length ? 'Hooks repaired.' : 'Hooks are already in place.';

/** True when the automation login is this account's config folder and it is signed out. */
export function automationSignedOut(remote: { configDir: string | null; signedIn: boolean | null } | null, account: { home?: string | null }): boolean {
  const bare = (p: string | null | undefined) => p?.replace(/[\\/]+$/, '') || null;
  return !!remote && remote.signedIn === false && !!bare(remote.configDir) && bare(remote.configDir) === bare(account.home);
}
