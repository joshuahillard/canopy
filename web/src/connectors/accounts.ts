import type { ConnectorAccount, ConnectorStatus } from './api';

/** The default account plus extra accounts that are signed in, mid sign-in, or kept by the caller. Empty leftover slots stay hidden. */
export const visibleAccounts = (accounts: ConnectorAccount[], keep: (a: ConnectorAccount) => boolean = () => false) =>
  accounts.filter((a) => a.default || a.status.signedIn || !!a.status.pending || keep(a));

/** How a finished sign-in ended. A CLI with no status command (Grok) cannot say it is signed in, so a clean finish counts as done. */
export const signInOutcome = (s: ConnectorStatus): { ok: boolean; error: string } => {
  const ok = s.signedIn || (!s.error && /unknown/i.test(s.detail));
  return { ok, error: ok ? '' : s.error || 'Sign-in did not finish. Try again.' };
};

/** Signed in, or just signed in to a CLI that cannot report it, so the row offers Sign out instead of a dead end. */
export const showsSignedIn = (s: ConnectorStatus, phase: string) => s.signedIn || (phase === 'done' && signInOutcome(s).ok);

/** Masks every email in a string: josh@gmail.com becomes j***@gmail.com. */
export const maskEmail = (text: string) => text.replace(/([^\s@<>()]{1})[^\s@<>()]*@([^\s@<>()]+\.[^\s@<>()]+)/g, '$1***@$2');
