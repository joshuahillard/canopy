import type { ReactNode } from 'react';

export const H = ({ children }: { children: ReactNode }) => <h3 className="text-[length:var(--fs-body)] font-semibold text-text">{children}</h3>;
export const Hint = ({ children }: { children: ReactNode }) => <p className="text-[length:var(--fs-meta)] text-text-2">{children}</p>;
export const Field = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-2"><H>{label}</H>{children}</div>
);
export const Row = ({ label, hint, title, className = '', children }: { label: string; hint?: string; title?: string; className?: string; children: ReactNode }) => (
  <div className={`st-row ${className}`} title={title}><div className="min-w-0"><div className="text-[length:var(--fs-body)] text-text">{label}</div>{hint && <Hint>{hint}</Hint>}</div>{children}</div>
);
export function Switch({ on, label, busy, onChange }: { on: boolean; label: string; busy?: boolean; onChange: (v: boolean) => void }) {
  return <button type="button" role="switch" aria-checked={on} aria-label={label} disabled={busy} className="st-sw" onClick={() => onChange(!on)} />;
}

export function Slider({ value, label, low, high, onChange }: { value: number; label: string; low: string; high: string; onChange: (v: number) => void }) {
  return (
    <div className="flex items-center gap-2 text-[length:var(--fs-meta)] text-text-2">
      <span aria-hidden>{low}</span>
      <input type="range" min={0} max={100} step={5} value={value} aria-label={label} aria-valuetext={`${value} percent solid`} className="st-range" onChange={(e) => onChange(Number(e.target.value))} />
      <span aria-hidden>{high}</span>
      <output className="min-w-12 text-right text-[length:var(--fs-body)] tabular-nums text-text" aria-hidden>{value <= 0 ? low : value >= 100 ? high : `${value}%`}</output>
    </div>
  );
}

export async function call<T>(url: string, method = 'GET', body?: unknown): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  try {
    const r = await fetch(url, { method, headers: body ? { 'content-type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined });
    const text = await r.text();
    let data: T | null = null;
    try { data = text ? JSON.parse(text) : null; } catch { /* not json */ }
    const error = r.ok ? undefined : ((data as { error?: string } | null)?.error ?? `Request failed (${r.status})`);
    return { ok: r.ok, status: r.status, data, error };
  } catch (e) {
    return { ok: false, status: 0, data: null, error: e instanceof Error ? e.message : 'Network error' };
  }
}
