// Temporary switch between the two layouts Josh is choosing from. Delete with the losing variant.
export type NotifVariant = 'a' | 'b';
export const notifVariant = (search = typeof location === 'undefined' ? '' : location.search): NotifVariant | null => {
  const v = new URLSearchParams(search).get('notif');
  return v === 'a' || v === 'b' ? v : null;
};
