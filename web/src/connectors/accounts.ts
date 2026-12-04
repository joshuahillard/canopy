import type { ConnectorAccount, ConnectorStatus } from './api';

/** The default account plus every extra account whose CLI is installed. A signed-out account stays listed so it can sign in again. */
export const visibleAccounts = (accounts: ConnectorAccount[]) =>
  accounts.filter((a) => a.default || a.status.installed);

/** How a finished sign-in ended. A CLI with no status command (Grok) cannot say it is signed in, so a clean finish counts as done. */
export const signInOutcome = (s: ConnectorStatus): { ok: boolean; error: string } => {
  const ok = s.signedIn || (!s.error && /unknown/i.test(s.detail));
  return { ok, error: ok ? '' : s.error || 'Sign-in did not finish. Try again.' };
};

/** Signed in, or just signed in to a CLI that cannot report it, so the row offers Sign out instead of a dead end. */
export const showsSignedIn = (s: ConnectorStatus, phase: string) => s.signedIn || (phase === 'done' && signInOutcome(s).ok);

/** Masks every email in a string: josh@gmail.com becomes j***@gmail.com. */
export const maskEmail = (text: string) => text.replace(/([^\s@<>()]{1})[^\s@<>()]*@([^\s@<>()]+\.[^\s@<>()]+)/g, '$1***@$2');
