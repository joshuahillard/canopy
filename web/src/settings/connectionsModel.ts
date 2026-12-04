const RECENT_MS = 15 * 60_000;

/** This PC and machines that pass the SSH probe are up. A machine without SSH is never probed, so a hook event in the last 15 minutes counts. */
export function machineUp(m: { local: boolean; ssh?: string }, probeOk: boolean, lastEvent: string | null, now = Date.now()): boolean {
  if (m.local || probeOk) return true;
  return !m.ssh && !!lastEvent && now - Date.parse(lastEvent) < RECENT_MS;
}

/** The repair script returns the list of hook entries it changed; an empty list means nothing needed fixing. */
export const hooksMessage = (r: { ok: boolean; changed?: string[] }) =>
  !r.ok ? 'Hook repair failed.' : r.changed?.length ? 'Hooks repaired.' : 'Hooks are already in place.';

/** True when the automation login is this account and it is signed out. Extra Claude accounts live at <data>/accounts/<id>, so the configDir basename is the account id. */
export function automationSignedOut(remote: { configDir: string | null; signedIn: boolean | null } | null, accountId: string): boolean {
  if (!remote || remote.signedIn !== false || !remote.configDir) return false;
  return remote.configDir.split(/[\\/]/).filter(Boolean).pop() === accountId;
}
