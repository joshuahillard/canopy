import { useEffect, useState } from 'react';
import { PageHeader } from './ui';
import { ago } from './sidebarRows';

interface AuditRow { ts: string; action: string; email?: string; sub?: string; role?: string; target?: string }

/** The team server's audit log (GET api/audit), newest first. */
export function TeamAudit({ now }: { now: number }) {
  const [rows, setRows] = useState<AuditRow[] | null>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    fetch('api/audit?limit=200').then((r) => (r.ok ? r.json() : Promise.reject(r.status === 403 ? 'Only admins can read the audit log.' : `Audit log: ${r.status}`)))
      .then(setRows, (e) => setError(String(e)));
  }, []);
  return (
    <section className="flex h-full min-h-0 flex-col overflow-y-auto p-[var(--space-r-5)]" aria-label="Audit log">
      <PageHeader title="Audit" subtitle="Sign-ins, denials, chats started and stopped, and prompts sent, newest first." />
      {error ? <p className="text-[length:var(--fs-body)] text-text-2" role="alert">{error}</p>
        : !rows ? <p className="text-[length:var(--fs-body)] text-text-2" role="status">Loading the audit log...</p>
        : rows.length === 0 ? <p className="text-[length:var(--fs-body)] text-text-2">Nothing recorded yet.</p>
        : <div className="cg-glass rounded-[var(--r-card)] px-[var(--space-4)]">
            {rows.map((r, i) => (
              <div key={i} className="st-row text-[length:var(--fs-body)]">
                <span className="w-44 shrink-0 font-medium text-text">{r.action}</span>
                <span className="min-w-0 flex-1 truncate text-text">{r.email ?? r.sub ?? 'system'}{r.role && <span className="text-text-2"> · {r.role}</span>}</span>
                <span className="min-w-0 flex-1 truncate font-mono text-[length:var(--fs-meta)] text-text-2" title={r.target}>{r.target}</span>
                <time className="shrink-0 text-[length:var(--fs-meta)] text-text-2" dateTime={r.ts} title={new Date(r.ts).toLocaleString()}>{ago(Date.parse(r.ts), now)}</time>
              </div>
            ))}
          </div>}
    </section>
  );
}
