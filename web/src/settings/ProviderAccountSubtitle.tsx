import { useState } from 'react';
import { maskEmail } from '../connectors/accounts';

export function PrivateEmail({ email, mask }: { email: string; mask: boolean }) {
  const [shown, setShown] = useState(false);
  const hidden = mask && !shown;
  return (
    <button type="button" className={hidden ? 'pv-blur' : undefined} aria-label={hidden ? 'Show account email' : undefined} onClick={() => setShown(!shown)}>
      {hidden ? maskEmail(email) : email}
    </button>
  );
}

export function ProviderAccountSubtitle({ ok, status, email, mask }: { ok: boolean; status: string; email?: string | null; mask: boolean }) {
  return (
    <p className="pv-sub flex min-w-0 items-center gap-2 truncate">
      <span aria-hidden className={`pv-dot ${ok ? 'is-ok' : ''}`} />
      <span className="truncate">{mask ? maskEmail(status) : status}</span>
      {email && <span className="min-w-0 truncate text-text-3"><PrivateEmail email={email} mask={mask} /></span>}
    </p>
  );
}
