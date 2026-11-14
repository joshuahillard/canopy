import { useCallback, useEffect, useRef, useState } from 'react';
import { Check, Loader, X } from 'lucide-react';
import { BrandLogo } from '../logos';
import type { LogoKind } from '../logos';
import { Button, GlassOverlay } from '../ui';
import { CanopyMark } from '../CanopyMark';
import { ConnectorIcon } from '../connectors/ConnectorIcon';
import { SignInPanel, useSignIn } from '../connectors/useSignIn';
import { Markdown, markdownStyles } from '../markdown';
import { firstLine, isNewer, nextAppUpdate, visibleHarness, whatsNew } from './logic';
import type { AppUpdateState } from './logic';

declare global {
  interface Window { __CANOPY_SHELL__?: { version: string } }
}

interface HarnessUpdate { id: 'claude' | 'codex'; label: string; installed: string; latest: string }
type RowState = { status: 'idle' } | { status: 'updating' } | { status: 'updated'; version: string } | { status: 'failed'; error: string };

const SEEN_KEY = 'canopy.notesSeen';
const OLD_KEYS = ['canopy.pendingUpdate', 'canopy.updatedTo', 'canopy.updatedFrom'];
const DISMISS_KEY = 'canopy.updateDismissed';
const HARNESS_DISMISS_KEY = 'canopy.harnessDismissed';
const readDismissed = (): string[] => { try { const v = JSON.parse(localStorage.getItem(HARNESS_DISMISS_KEY) ?? '[]'); return Array.isArray(v) ? v : []; } catch { return []; } };
const CHECK_MS = 10 * 60 * 1000;
const STALL_MS = 120_000;

async function runHarnessUpdate(id: string): Promise<RowState> {
  try {
    const res = await fetch(`api/harness-updates/${encodeURIComponent(id)}`, { method: 'POST' });
    const body = await res.json().catch(() => ({}));
    if (body?.ok) return { status: 'updated', version: String(body.version ?? '') };
    return { status: 'failed', error: String(body?.error ?? `Update failed (${res.status}).`) };
  } catch (e) {
    return { status: 'failed', error: e instanceof Error ? e.message : String(e) };
  }
}

function HarnessCard() {
  const [updates, setUpdates] = useState<HarnessUpdate[]>([]);
  const [rows, setRows] = useState<Record<string, RowState>>({});
  useEffect(() => {
    let live = true;
    fetch('api/harness-updates').then(r => (r.ok ? r.json() : null)).then(b => {
      if (live && Array.isArray(b?.updates)) setUpdates(visibleHarness(b.updates, readDismissed()));
    }).catch(() => undefined);
    return () => { live = false; };
  }, []);
  if (updates.length === 0) return null;
  const stateOf = (id: string): RowState => rows[id] ?? { status: 'idle' };
  const busy = updates.some(u => stateOf(u.id).status === 'updating');
  const pending = updates.filter(u => ['idle', 'failed'].includes(stateOf(u.id).status));
  const anyUpdated = updates.some(u => stateOf(u.id).status === 'updated');
  const start = (targets: HarnessUpdate[]) => {
    for (const u of targets) {
      setRows(r => ({ ...r, [u.id]: { status: 'updating' } }));
      void runHarnessUpdate(u.id).then(res => setRows(r => ({ ...r, [u.id]: res })));
    }
  };
  return (
    <section className="up-card" aria-label="Harness updates">
      <div className="up-head">
        <span className="up-title">{updates.length === 1 ? 'Harness update available' : 'Harness updates available'}</span>
        {pending.length > 1 && <Button className="up-sm" onClick={() => { if (window.confirm(`Update ${pending.length} harnesses now?`)) start(pending); }}>Update all</Button>}
        <button type="button" className="up-x" aria-label="Dismiss harness updates" disabled={busy} onClick={() => { localStorage.setItem(HARNESS_DISMISS_KEY, JSON.stringify([...new Set([...readDismissed(), ...updates.map((u) => `${u.id}@${u.latest}`)])])); setUpdates([]); }}><X size={14} /></button>
      </div>
      {updates.map(u => {
        const s = stateOf(u.id);
        return (
          <div key={u.id}>
            <div className="up-row">
              <BrandLogo kind={u.id as LogoKind} size={16} />
              <span className="up-label">{u.label}</span>
              {s.status === 'updated'
                ? <span className="up-ok"><Check size={14} />Updated to {s.version}</span>
                : <>
                    <span className="up-ver">{u.installed} → {u.latest}</span>
                    <Button className="up-sm" disabled={s.status === 'updating'} onClick={() => start([u])}>
                      {s.status === 'updating' ? <><Loader size={12} className="up-spin" />Updating</> : s.status === 'failed' ? 'Retry' : 'Update'}
                    </Button>
                  </>}
            </div>
            {s.status === 'failed' && <p className="up-err" role="alert">{s.error}</p>}
          </div>
        );
      })}
      <p className="up-foot">{anyUpdated ? "Model picker refreshed with the new version's models." : 'Update a CLI to get its newest models.'}</p>
    </section>
  );
}

function AppUpdateCard({ current }: { current: string }) {
  const [doc, setDoc] = useState<{ version: string; notes?: string } | null>(null);
  const [state, setState] = useState<AppUpdateState>({ status: 'idle' });
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const [needsSignIn, setNeedsSignIn] = useState(false);
  const check = useRef<() => Promise<void>>(async () => undefined);
  useEffect(() => {
    let live = true;
    check.current = async () => {
      const d = await fetch('api/shell-update/latest.json').then(r => (r.status === 200 ? r.json() : null)).catch(() => null);
      if (!live) return;
      if (typeof d?.version === 'string' && isNewer(d.version, current)) { setDoc(d); setNeedsSignIn(false); return; }
      const st = await fetch('api/shell-update/status').then(r => (r.ok ? r.json() : null)).catch(() => null);
      if (live) setNeedsSignIn(st?.state === 'needs-sign-in');
    };
    const run = () => void check.current();
    run();
    const iv = setInterval(run, CHECK_MS);
    window.addEventListener('focus', run);
    return () => { live = false; clearInterval(iv); window.removeEventListener('focus', run); };
  }, [current]);
  const si = useSignIn('github', () => void check.current());
  useEffect(() => {
    // The shell reports a failed download or install right away instead of waiting for the stall timer.
    const failed = () => { clearTimeout(timer.current); setState(s => nextAppUpdate(s, 'timeout')); };
    window.addEventListener('canopy:update-failed', failed);
    return () => { clearTimeout(timer.current); window.removeEventListener('canopy:update-failed', failed); };
  }, []);
  const start = useCallback(() => {
    setState(s => nextAppUpdate(s, 'start'));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setState(s => nextAppUpdate(s, 'timeout')), STALL_MS);
    window.location.assign('/__canopy/update');
  }, []);
  const [dismissed, setDismissed] = useState(() => { try { return sessionStorage.getItem(DISMISS_KEY) === '1'; } catch { return false; } });
  const dismissX = (
    <button type="button" className="up-x up-corner" aria-label="Dismiss update notification" onClick={() => { try { sessionStorage.setItem(DISMISS_KEY, '1'); } catch { /* storage blocked */ } setDismissed(true); }}><X size={14} /></button>
  );
  if (dismissed) return null;
  if (!doc) {
    if (!needsSignIn) return null;
    return (
      <section className="up-card" aria-label="Canopy update sign-in">
        {dismissX}
        <div className="up-main">
          <div className="up-row" style={{ padding: 0 }}>
            <ConnectorIcon id="github" icon="github" />
            <span className="up-label" style={{ whiteSpace: 'normal' }}>Sign in to GitHub to get Canopy updates</span>
          </div>
          <SignInPanel label="Sign in to GitHub" phase={si.phase} error={si.error} prompt={si.prompt} onClick={() => void si.start()} />
        </div>
      </section>
    );
  }
  const sub = firstLine(doc.notes);
  return (
    <section className="up-card" aria-label="App update">
      {state.status === 'updating' ? null : dismissX}
      <div className="up-main">
        <div className="up-body">
          <span className="up-title">Update available</span>
          {state.status === 'updating' ? <span className="up-sub is-wrap">Updating to {doc.version}. Canopy restarts when it is done.</span>
            : state.status === 'stalled' ? <span className="up-sub is-wrap">Update to {doc.version} did not start</span>
            : <span className="up-sub">Canopy {current} → {doc.version}{sub ? ` · ${sub}` : ''}</span>}
        </div>
        <div className="up-actions">
          {state.status === 'updating'
            ? <Button variant="primary" className="up-sm" disabled><Loader size={12} className="up-spin" />Updating</Button>
            : state.status === 'stalled'
              ? <Button variant="primary" className="up-sm" onClick={start}>Retry</Button>
              : <Button variant="primary" className="up-sm" onClick={start}>Update and restart</Button>}
        </div>
      </div>
    </section>
  );
}

interface Notes { version: string; date?: string; name?: string; markdown: string }

function NotesDialog({ version, since, onClose }: { version: string; since: string | null; onClose: () => void }) {
  const [notes, setNotes] = useState<Notes | 'missing' | null>(null);
  useEffect(() => {
    let live = true;
    fetch(`api/shell-update/notes/${encodeURIComponent(version)}${since ? `/since/${encodeURIComponent(since)}` : ''}`).then(r => (r.ok ? r.json() : null))
      .then(n => { if (live) setNotes(n && typeof n.markdown === 'string' && n.markdown.trim() ? n : 'missing'); })
      .catch(() => { if (live) setNotes('missing'); });
    return () => { live = false; };
  }, [version, since]);
  const date = notes && notes !== 'missing' && notes.date ? ` · ${new Date(`${notes.date}T12:00:00`).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' })}` : '';
  return (
    <GlassOverlay open onClose={onClose} labelledBy="up-notes-title" className="up-dialog">
      <style>{markdownStyles}</style>
      <div className="up-dialog-head">
        <div style={{ flex: 1, minWidth: 0 }}>
          <h2 id="up-notes-title">What's new</h2>
          <p>Canopy {version}{date}</p>
        </div>
        <button type="button" className="up-x" aria-label="Close release notes" onClick={onClose}><X size={14} /></button>
      </div>
      <div className="up-dialog-body">
        {notes === null ? <p style={{ color: 'var(--text-3)' }}>Loading release notes.</p>
          : notes === 'missing' ? <p style={{ color: 'var(--text-2)' }}>Release notes for this version are not available.</p>
          : <Markdown text={notes.markdown} />}
      </div>
    </GlassOverlay>
  );
}

function WhatsNewCard({ version, since, onDismiss }: { version: string; since: string | null; onDismiss: () => void }) {
  const [open, setOpen] = useState(false);
  return (
    <section className="up-card" aria-label="Update installed">
      <button type="button" className="up-link" onClick={() => setOpen(true)}>
        <CanopyMark size={16} />
        <span className="up-body">
          <span className="up-title">Updated to {version}</span>
          <span className="up-sub">What's new</span>
        </span>
      </button>
      <button type="button" className="up-x up-corner" aria-label="Dismiss update notification" onClick={onDismiss}><X size={14} /></button>
      {open && <NotesDialog version={version} since={since} onClose={() => setOpen(false)} />}
    </section>
  );
}

function initialWhatsNew(shell: string | null): { show: string | null; since: string | null } {
  try {
    const seen = localStorage.getItem(SEEN_KEY);
    const q = new URLSearchParams(window.location.search).get('whatsnew');
    if (q) return { show: q, since: seen };
    const w = whatsNew(shell, seen, localStorage.getItem('canopy.tour') === 'done');
    if (w.record) localStorage.setItem(SEEN_KEY, w.record);
    return w;
  } catch { return { show: null, since: null }; }
}

export function UpdateBubbles() {
  const shell = window.__CANOPY_SHELL__?.version ?? null;
  const [{ show, since }, setNews] = useState(() => initialWhatsNew(shell));
  const dismiss = () => {
    try {
      if (show) localStorage.setItem(SEEN_KEY, show);
      for (const k of OLD_KEYS) localStorage.removeItem(k);
    } catch { /* storage blocked */ }
    setNews({ show: null, since: null });
  };
  return (
    <div className="up-stack" role="status">
      <HarnessCard />
      {show ? <WhatsNewCard version={show} since={since} onDismiss={dismiss} /> : shell && <AppUpdateCard current={shell} />}
    </div>
  );
}
