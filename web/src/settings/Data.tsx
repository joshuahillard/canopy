import { useEffect, useState } from 'react';
import { Button } from '../ui';
import { Field, Hint, call } from './ui';

interface SetupView { historySince?: string | null }

/** Start fresh sets historySince on the server. Nothing is deleted; older chats stop being listed on every device. */
export function DataSection() {
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');

  useEffect(() => {
    void call<SetupView>('api/setup').then((r) => setSince(r.ok ? (r.data?.historySince ?? null) : null));
  }, []);

  const start = async () => {
    setBusy(true); setErr('');
    const r = await call<SetupView>('api/setup', 'PUT', { historySince: 'now' });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not start fresh'); return; }
    window.location.reload();
  };

  const showAll = async () => {
    setBusy(true); setErr('');
    const r = await call<SetupView>('api/setup', 'PUT', { historySince: null });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not show hidden chats'); return; }
    window.location.reload();
  };

  return (
    <>
      <Field label="Chat history">
        <Hint>{since ? `Showing chats since ${new Date(since).toLocaleString()}.` : 'Showing every chat.'}</Hint>
        {!asking && <div><Button className="st-danger" variant="ghost" title="Hides chats that began before now, on every device. Nothing is deleted." onClick={() => setAsking(true)}>Start fresh</Button></div>}
        {since && !asking && <div><Button variant="ghost" disabled={busy} title="Undoes Start fresh and lists every chat again." onClick={showAll}>Show hidden chats</Button></div>}
        {asking && (
          <div role="group" aria-label="Confirm start fresh" className="flex items-center gap-2">
            <span className="text-[13px] text-text">Hide all chats started before now?</span>
            <Button className="st-danger" variant="ghost" disabled={busy} onClick={start}>{busy ? 'Working...' : 'Hide old chats'}</Button>
            <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
          </div>
        )}
        {err && <p role="alert" className="text-[var(--fs-meta)] text-stale">{err}</p>}
      </Field>
    </>
  );
}
