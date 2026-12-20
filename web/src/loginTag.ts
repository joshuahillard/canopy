import { useAccounts } from './connectors/api.ts';

/** The claude accounts a chat can have run on: the default one first, as the connector lists them. */
type Accounts = readonly { id: string; name: string; default: boolean }[];

const slug = (name: string) => name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

/** The tag for a chat's account: its account name as a slug (`work`, `account-2`). A chat with no account, or the default account's id, takes the default account's name. */
export function loginTagOf(account: string | null | undefined, accounts: Accounts): string | null {
  const a = (account ? accounts.find((x) => x.id === account) : null) ?? (!account || /^[a-z]+$/.test(account) ? accounts.find((x) => x.default) : null);
  return (a && slug(a.name)) || null;
}

/** Tag lookup from the claude connector's account list. Null until the list loads or when the account is gone. */
export function useLoginTag(): (account: string | null | undefined) => string | null {
  const accounts = useAccounts('claude');
  return (account) => loginTagOf(account, accounts);
}
