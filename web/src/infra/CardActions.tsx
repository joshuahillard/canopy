import { useEffect, useRef, useState } from 'react';
import { BellOff, Check, Clock, Copy, ExternalLink, FileText, FolderOpen, Pause, Play, RefreshCw, Wrench } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { Button, GlassOverlay, Shimmer } from '../ui';
import { actionsFor, postAction, startFixChat, type CardAction } from './actions';
import { safeHref } from '../safeHref';
import { logOf, type ActionKey, type ActionResult, type Card, type CardExtra } from './types';

const ICON: Record<string, LucideIcon> = { run: Play, pause: Pause, resume: Play, refresh: RefreshCw, snooze: Clock, unsnooze: BellOff, log: FileText, copy: Copy, vercel: ExternalLink, reveal: FolderOpen, fix: Wrench };
const DIALOG_TEXT: Record<string, (n: string) => string> = {
  pause: (n) => `Pause stops ${n} from running on its schedule until you resume it.`,
  resume: (n) => `Resume lets ${n} run on its schedule again.`,
  refresh: (n) => `Refresh reads the local sources again and rebuilds ${n}.`,
};
const DONE: Record<string, string> = { run: 'Started', pause: 'Paused', resume: 'Resumed', refresh: 'Refreshed', unsnooze: 'Unsnoozed' };
const SNOOZE = [1, 4, 24];
const clock = (t: number) => new Date(t).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
const fileHref = (p: string) => `file://${p.startsWith('/') ? '' : '/'}${encodeURI(p.replace(/\\/g, '/')).replace(/#/g, '%23').replace(/\?/g, '%3F')}`;
const openPath = (href: string) => fetch('api/open-path', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ href }) })
  .then(async (r) => { if (!r.ok) throw new Error(((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? `Could not open it (${r.status}).`); });

/** The action row for one card: confirms, pending and result states. */
export function CardActions({ card, extra }: { card: Card; extra: CardExtra | null }) {
  const [ask, setAsk] = useState<string | null>(null); // key awaiting confirm (inline or dialog), 'snooze' for the hours picker
  const [pending, setPending] = useState<string | null>(null);
  const [line, setLine] = useState<{ text: string; bad: boolean; n: number } | null>(null);
  const [copied, setCopied] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => { setAsk(null); setPending(null); setLine(null); }, [card.id]);
  const show = (text: string, bad = false) => { clearTimeout(timer.current); setLine((l) => ({ text, bad, n: (l?.n ?? 0) + 1 })); timer.current = setTimeout(() => setLine(null), 6000); };

  const send = async (key: ActionKey, hours?: number) => {
    setAsk(null); setPending(key);
    let res: ActionResult;
    try { res = await postAction(card.id, key, hours); } catch (e) { res = { ok: false, action: key, error: e instanceof Error ? e.message : 'Could not reach Canopy.' }; }
    setPending(null);
    if (!res.ok) { show(res.error ?? 'The action failed.', true); return; }
    show(key === 'snooze' && res.snoozedUntil ? `Snoozed until ${clock(res.snoozedUntil)}` : `${DONE[key] ?? 'Done'}${key === 'run' ? ` ${clock(Date.now())}` : ''}`);
  };
  const local = (a: CardAction) => {
    if (a.key === 'fix') { startFixChat(card, extra); return; }
    if (a.key === 'copy') { void navigator.clipboard?.writeText(card.fix ?? '').then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }, () => {}); return; }
    if (a.key === 'vercel') { const h = card.link ? safeHref(card.link) : undefined; if (h) window.open(h, '_blank', 'noopener,noreferrer'); return; }
    const path = a.key === 'log' ? logOf(extra)?.path : extra?.plistPath;
    if (path) openPath(fileHref(path)).catch((e: unknown) => show(e instanceof Error ? e.message : 'Could not reach Canopy to open it.', true));
  };
  const press = (a: CardAction) => {
    if (a.key === 'snooze') { setAsk('snooze'); return; }
    if (a.mutating && a.confirm) { setAsk(a.key); return; }
    if (a.mutating) void send(a.key as ActionKey); else local(a);
  };

  const actions = actionsFor(card);
  const dialog = ask && DIALOG_TEXT[ask] ? actions.find((a) => a.key === ask) : undefined;
  const titleId = `ifr-act-${card.id}`;
  return (
    <div className="ifr-actions">
      <div className="ifr-act-row">
        {actions.map((a) => {
          const Icon = a.key === 'copy' && copied ? Check : ICON[a.key];
          if (a.key === 'snooze' && ask === 'snooze') {
            return <span key={a.key} className="ifr-act-ask" role="group" aria-label="Snooze for"><span className="ifr-body">Snooze for</span>
              {SNOOZE.map((h) => <Button key={h} onClick={() => void send('snooze', h)}>{h} h</Button>)}
              <Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button></span>;
          }
          if (a.confirm === 'inline' && ask === a.key) {
            return <span key={a.key} className="ifr-act-ask" role="group" aria-label={`Confirm ${a.label}`}><span className="ifr-body">{a.label} {card.name}?</span>
              <Button variant="primary" onClick={() => void send(a.key as ActionKey)}>{a.label}</Button>
              <Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button></span>;
          }
          const busy = pending === a.key;
          return <Button key={a.key} icon={Icon} disabled={pending !== null} onClick={() => press(a)}>{busy ? <Shimmer>{a.label}</Shimmer> : a.key === 'copy' && copied ? 'Copied' : a.label}</Button>;
        })}
      </div>
      {line && <p key={line.n} className={`ifr-act-result${line.bad ? ' is-bad' : ''}`} role="status">{line.text}</p>}
      <GlassOverlay open={!!dialog} onClose={() => setAsk(null)} labelledBy={titleId} className="ifr-act-dialog">
        {dialog && (
          <div className="ifr-act-dialog-body">
            <h3 id={titleId} className="ifr-sub">{dialog.label} {card.name}?</h3>
            <p className="ifr-body">{DIALOG_TEXT[dialog.key](card.name)}</p>
            <div className="ifr-act-dialog-actions">
              <Button variant="ghost" onClick={() => setAsk(null)}>Cancel</Button>
              <Button variant="primary" onClick={() => void send(dialog.key as ActionKey)}>{dialog.label}</Button>
            </div>
          </div>
        )}
      </GlassOverlay>
    </div>
  );
}
