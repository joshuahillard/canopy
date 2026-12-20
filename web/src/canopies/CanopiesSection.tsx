import { useEffect, useState } from 'react';

/** A fold state remembered in localStorage. Open unless saved as folded; `closed` flips the default for a key never saved. */
export function useFold(key: string, closed = false): [boolean, () => void] {
  const [open, setOpen] = useState(() => (localStorage.getItem(key) ?? (closed ? '0' : '1')) !== '0');
  useEffect(() => { localStorage.setItem(key, open ? '1' : '0'); }, [key, open]);
  return [open, () => setOpen((o) => !o)];
}
