/** Foreman account lookup for a chat folder. Contract stub: the Foreman lane fills it in.
 * Returns the account a folder belongs to (the folder itself or any folder under it), or null. */
export interface ChatAccount { key: string; folder: string }
export function useAccountOf(): (cwd?: string | null) => ChatAccount | null {
  return () => null;
}
/** Count of accounts for the sidebar Customers badge, or null when no Foreman workspace is registered. */
export function useAccountCount(): number | null {
  return null;
}
