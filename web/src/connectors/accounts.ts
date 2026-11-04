import type { ConnectorAccount } from './api';

/** The default account plus extra accounts that are signed in or mid sign-in. Empty leftover slots stay hidden. */
export const visibleAccounts = (accounts: ConnectorAccount[]) =>
  accounts.filter((a) => a.default || a.status.signedIn || !!a.status.pending);
