import { useState } from 'react';

/** An account email that blurs until clicked when masking is on. */
export function PrivateEmail({ email, mask }: { email: string; mask: boolean }) {
  const [shown, setShown] = useState(false);
  const hidden = mask && !shown;
  return (
    <button type="button" className={hidden ? 'pv-blur' : ''} aria-label={hidden ? 'Show account email' : undefined} onClick={() => setShown((s) => !s)}>{email}</button>
  );
}

/** Status dot and line, then the account email when known. */
export function ProviderAccountSubtitle({ ok, status, email, mask }: { ok: boolean; status: string; email?: string | null; mask: boolean }) {
  return (
    <p className="pv-sub flex min-w-0 items-center gap-[var(--space-r-2)]">
      <span className={`pv-dot ${ok ? 'is-ok' : ''}`} aria-hidden />
      <span className="min-w-0 truncate">{status}</span>
      {email && <span className="min-w-0 truncate text-text-3"><PrivateEmail email={email} mask={mask} /></span>}
    </p>
  );
}
