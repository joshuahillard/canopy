import { useState } from 'react';
import { maskEmail } from '../../connectors/accounts';

/** An account email shown masked until clicked when masking is on. */
export function PrivateEmail({ email, mask }: { email: string; mask: boolean }) {
  const [shown, setShown] = useState(false);
  const hidden = mask && !shown;
  return (
    <button type="button" aria-label={hidden ? 'Show account email' : undefined} onClick={() => setShown((s) => !s)}>{hidden ? maskEmail(email) : email}</button>
  );
}

/** Status dot and line, then the account email when known. Emails inside the status are masked too. */
export function ProviderAccountSubtitle({ ok, status, email, mask }: { ok: boolean; status: string; email?: string | null; mask: boolean }) {
  return (
    <p className="pv-sub flex min-w-0 items-center gap-[var(--space-r-2)]">
      <span className={`pv-dot ${ok ? 'is-ok' : ''}`} aria-hidden />
      <span className="min-w-0 truncate">{mask ? maskEmail(status) : status}</span>
      {email && <span className="min-w-0 truncate text-text-3"><PrivateEmail email={email} mask={mask} /></span>}
    </p>
  );
}
