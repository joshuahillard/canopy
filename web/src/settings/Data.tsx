import { useEffect, useState } from 'react';
import { Button } from '../ui';
import { Field, Hint, Row, call } from './ui';

interface SetupView { historySince?: string | null }

/** Start fresh sets historySince on the server. Nothing is deleted; older chats stop being listed on every device. */
export function DataSection() {
  const [since, setSince] = useState<string | null | undefined>(undefined);
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [loadErr, setLoadErr] = useState('');

  useEffect(() => {
    void call<SetupView>('api/setup').then((r) => {
      if (r.ok) setSince(r.data?.historySince ?? null);
      else setLoadErr(r.error ?? 'request failed');
    });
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
        <Hint>{loadErr ? `Could not read the history setting: ${loadErr}.` : since === undefined ? 'Loading' : since ? `Showing chats since ${new Date(since).toLocaleString()}.` : 'Showing every chat.'}</Hint>
        {!asking && (
          <Row label="Start fresh" hint="Hides chats that began before now, on every device. Nothing is deleted.">
            <Button className="st-danger" variant="ghost" onClick={() => setAsking(true)}>Start fresh</Button>
          </Row>
        )}
        {since && !asking && (
          <Row label="Show hidden chats" hint="Undoes Start fresh and lists every chat again.">
            <Button variant="ghost" disabled={busy} onClick={() => void showAll()}>Show hidden chats</Button>
          </Row>
        )}
        {asking && (
          <Row label="Confirm start fresh">
            <div role="group" aria-label="Confirm start fresh" className="flex flex-wrap items-center justify-end gap-2">
              <Button className="st-danger" variant="ghost" disabled={busy} onClick={() => void start()}>{busy ? 'Working...' : 'Hide old chats'}</Button>
              <Button variant="ghost" disabled={busy} onClick={() => setAsking(false)}>Cancel</Button>
            </div>
          </Row>
        )}
        {err && <p role="alert" className="text-[length:var(--fs-meta)] text-stale">{err}</p>}
      </Field>
    </>
  );
}
