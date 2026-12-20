import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, MoreHorizontal, PanelRight, RotateCcw, Send, Settings } from 'lucide-react';
import { Button, GlassOverlay, IconButton, Segmented } from '../ui';
import { Menu } from '../ui/Menu';
import { Markdown } from '../markdown';
import { composing } from '../shortcuts';
import { CanopyLogo } from './CanopyLogo';
import { CanopyDetails, type DetailTab } from './CanopyDetails';
import { CanopySettings, ConfirmReset } from './CanopySettings';
import { setCanopyMode, useCanopyMode } from './route';
import { dispatchCanopy, sendCanopyMessage, useCanopyChat, useCanopyDetail, useHabits, whenLabel, type CanopyDetail, type CanopySummary, type RunCard } from './api';

const AutomationsPage = lazy(() => import('../automations/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));

type Item = { at: number; kind: 'user' | 'say'; key: string; text: string; from?: string } | { at: number; kind: 'run'; key: string; run: RunCard };
type Status = 'idle' | 'running' | 'needs-you';
const STATUS_LABEL: Record<Status, string> = { idle: 'Idle', running: 'Running now', 'needs-you': 'Needs you' };

const PANEL_KEY = 'canopy.canopyPanel';
const MIN_W = 288, MAX_W = 640, DEFAULT_W = 360;
const readPanel = (): { open: boolean; width: number } => {
  try { const j = JSON.parse(localStorage.getItem(PANEL_KEY) ?? ''); return { open: j.open !== false, width: Math.min(MAX_W, Math.max(MIN_W, Number(j.width) || DEFAULT_W)) }; } catch { return { open: true, width: DEFAULT_W }; }
};

export function CanopyView({ canopy, all }: { canopy: CanopySummary; all: CanopySummary[] }) {
  const [panel, setPanel] = useState(readPanel);
  const [tab, setTab] = useState<DetailTab>('overview');
  const [dialog, setDialog] = useState<'settings' | 'reset' | null>(null);
  const [handTo, setHandTo] = useState<string | null>(null);
  useEffect(() => { setTab('overview'); setDialog(null); }, [canopy.id]);
  useEffect(() => { try { localStorage.setItem(PANEL_KEY, JSON.stringify(panel)); } catch { /* storage off */ } }, [panel]);
  const [chat, reloadChat] = useCanopyChat(canopy.id);
  const [habits] = useHabits(canopy.id);
  const mode = useCanopyMode();
  const [fetched] = useCanopyDetail(canopy.id);
  const detail: CanopyDetail = fetched ?? { id: canopy.id, name: canopy.name, color: canopy.color, job: canopy.job, model: '', effort: '', chatId: canopy.chatId, archived: [] };
  const list = habits;
  const status: Status = canopy.busy ? 'running' : list?.some((h) => h.lastRun?.needsInput || h.lastRun?.status === 'waiting') ? 'needs-you' : 'idle';
  const others = all.filter((c) => c.id !== canopy.id);

  const drag = (e: React.PointerEvent) => {
    e.preventDefault();
    const startX = e.clientX, startW = panel.width;
    const move = (ev: PointerEvent) => setPanel((p) => ({ ...p, width: Math.min(MAX_W, Math.max(MIN_W, startW + startX - ev.clientX)) }));
    const up = () => { window.removeEventListener('pointermove', move); window.removeEventListener('pointerup', up); };
    window.addEventListener('pointermove', move); window.addEventListener('pointerup', up);
  };
  const nudge = (e: React.KeyboardEvent) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
    e.preventDefault();
    setPanel((p) => ({ ...p, width: Math.min(MAX_W, Math.max(MIN_W, p.width + (e.key === 'ArrowLeft' ? 24 : -24))) }));
  };

  return (
    <div className="cn-view relative flex min-h-0 min-w-0 flex-1 text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <div className="cn-main">
        <div className="cn-bar">
          <span className="cn-chip" data-testid="canopy-state"><span className={`cn-dot${status === 'running' ? ' is-busy' : status === 'needs-you' ? ' is-needs' : ''}`} />{STATUS_LABEL[status]}</span>
          <Segmented label="View" value={mode} onChange={setCanopyMode} options={[{ value: 'chat', label: 'Chat' }, { value: 'automations', label: 'Seasons' }]} />
          <span className="grow" />
          {others.length > 0 && (
            <Menu label="Hand to another Canopy" title="Hand to" width={220} className="nk-btn nk-btn-default cn-trigger"
              trigger={<><ArrowRight size={16} />Hand to</>}
              entries={[{ heading: 'Hand to' }, ...others.map((c) => ({ value: c.id, label: c.name, icon: <CanopyLogo id={c.id} color={c.color} size={16} /> }))]}
              onSelect={setHandTo} />
          )}
          <Menu label={`${canopy.name} menu`} title="Canopy menu" width={200} className="nk-btn nk-btn-default cn-trigger" trigger={<MoreHorizontal size={16} />}
            entries={[{ heading: 'Canopy' }, { value: 'settings', label: 'Settings', icon: <Settings size={16} /> }, { value: 'reset', label: 'Reset chat', icon: <RotateCcw size={16} /> }]} onSelect={(v) => setDialog(v as 'settings' | 'reset')} />
          {mode === 'chat' && <IconButton icon={PanelRight} label={panel.open ? 'Hide details' : 'Show details'} active={panel.open} onClick={() => setPanel((p) => ({ ...p, open: !p.open }))} />}
        </div>
        {mode === 'automations'
          ? <div className="cn-auto"><Suspense fallback={null}><AutomationsPage canopy={canopy.id} onOpenChat={(key) => window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: key }))} /></Suspense></div>
          : <ChatPane key={canopy.id} canopy={canopy} detail={detail} status={status} chat={chat} reload={reloadChat} />}
      </div>
      {mode === 'chat' && panel.open && (
        <>
          <div className="cn-resize" role="separator" aria-orientation="vertical" aria-label="Resize details" aria-valuenow={panel.width} aria-valuemin={MIN_W} aria-valuemax={MAX_W} tabIndex={0} onPointerDown={drag} onKeyDown={nudge} />
          <aside className="cn-aside" style={{ width: panel.width }} aria-label={`${canopy.name} details`}>
            <CanopyDetails detail={detail} chat={chat} habits={list} tab={tab} onTab={setTab} busy={canopy.busy} />
          </aside>
        </>
      )}
      {dialog === 'settings' && <CanopySettings key={detail.id} detail={detail} onClose={() => setDialog(null)} />}
      {dialog === 'reset' && <ConfirmReset detail={detail} onClose={() => setDialog(null)} onDone={() => { setDialog(null); void reloadChat(); }} />}
      {handTo && <HandTo from={canopy} to={others.find((c) => c.id === handTo)!} onClose={() => setHandTo(null)} />}
    </div>
  );
}

/** Logo on a name pill, then the status line. With no messages yet it fills the pane and says hello. */
function CanopyHeader({ canopy, detail, status, greeting }: { canopy: CanopySummary; detail: CanopyDetail; status: Status; greeting: boolean }) {
  return (
    <header className={`cn-hero${greeting ? ' is-greeting' : ''}`}>
      <CanopyLogo id={canopy.id} color={canopy.color} size={greeting ? 56 : 36} />
      <div className="cn-pill"><h1 className="cn-pill-name">{canopy.name}</h1></div>
      {greeting
        ? <p className="cn-greet">{detail.job ? `I handle this: ${detail.job}. Ask what is going on, or hand me work.` : 'Ask me something, or hand me work.'}</p>
        : <span className="cn-meta cn-status"><span className={`cn-dot${status === 'running' ? ' is-busy' : status === 'needs-you' ? ' is-needs' : ''}`} />{STATUS_LABEL[status]}</span>}
    </header>
  );
}

function ChatPane({ canopy, detail, status, chat, reload }: { canopy: CanopySummary; detail: CanopyDetail; status: Status; chat: ReturnType<typeof useCanopyChat>[0]; reload: () => Promise<void> }) {
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const items = useMemo<Item[]>(() => {
    if (!chat) return [];
    const ev: Item[] = chat.events.flatMap((e, i): Item[] => (e.type === 'user' || e.type === 'assistant_text') && e.text?.trim()
      ? [{ at: Date.parse(e.ts ?? '') || 0, kind: e.type === 'user' ? 'user' : 'say', key: `e${e.seq ?? i}`, text: e.text, from: e.from }] : []);
    const runs: Item[] = chat.runs.filter((r) => r.kind !== 'season').map((r) => ({ at: Date.parse(r.startedAt) || 0, kind: 'run', key: r.sessionId, run: r }));
    return [...ev, ...runs].sort((a, b) => a.at - b.at);
  }, [chat]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [items.length]);
  const newest = chat?.runs.find((r) => r.kind !== 'season')?.sessionId;
  const greeting = !!chat && items.length === 0;
  const send = useCallback(async () => {
    if (!text.trim() || sending) return;
    const sent = text;
    setSending(true); setError('');
    const r = await sendCanopyMessage(canopy.id, sent);
    setSending(false);
    if (!r.ok) { setError(r.error ?? 'Could not send'); return; }
    setText((now) => (now === sent ? '' : now));
    await reload();
  }, [text, sending, canopy.id, reload]);
  return (
    <>
      <div className={`cn-scroll${greeting ? ' is-greeting' : ''}`}>
        <div className="cn-msgs">
          <CanopyHeader canopy={canopy} detail={detail} status={status} greeting={greeting} />
          {items.map((it) => it.kind === 'run' ? (
            <div key={it.key} id={`cn-run-${it.key}`} className="cg-glass cn-run">
              <div className="cn-run-head">
                <span className={`cn-dot${canopy.busy && it.key === newest ? ' is-busy' : ''}`} />
                <span className="cn-title">{it.run.title}</span>
                <span className="cn-chip">{it.run.kind === "run" ? "cloud run" : "season"}</span>
                <span className="grow" />
                <span className="cn-meta">{whenLabel(it.run.startedAt)}</span>
              </div>
              {it.run.resultLine && <ul><li>{it.run.resultLine}</li></ul>}
            </div>
          ) : it.kind === 'user' ? (
            <div key={it.key} className="cn-me">{it.from && <span className="cn-meta">From {it.from}: </span>}{it.text}</div>
          ) : (
            <div key={it.key} className="cn-say"><Markdown text={it.text} /></div>
          ))}
          <div ref={end} />
        </div>
      </div>
      {error && <p role="alert" className="cn-error">{error}</p>}
      <form className="cg-glass cn-composer" onSubmit={(e) => { e.preventDefault(); void send(); }}>
        <textarea rows={1} value={text} placeholder={`Message ${canopy.name}`} aria-label={`Message ${canopy.name}`} onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !composing(e.nativeEvent)) { e.preventDefault(); void send(); } }} />
        <IconButton type="submit" icon={Send} label="Send" disabled={sending || !text.trim()} />
      </form>
    </>
  );
}

function HandTo({ from, to, onClose }: { from: CanopySummary; to: CanopySummary; onClose: () => void }) {
  const [task, setTask] = useState('');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true); setErr('');
    const r = await dispatchCanopy(from.id, to.id, task);
    setBusy(false);
    if (r.ok) onClose(); else setErr(r.error ?? 'Could not hand off');
  };
  return (
    <GlassOverlay open onClose={onClose} label={`Hand to ${to.name}`} className="cn-dialog">
      <form className="cn-form" onSubmit={(e) => { e.preventDefault(); void go(); }}>
        <div className="cn-pane-head"><CanopyLogo id={to.id} color={to.color} size={20} /><span className="cn-title">Hand to {to.name}</span></div>
        <textarea autoFocus className="st-input cn-task" rows={4} placeholder={`What should ${to.name} do?`} aria-label="Task" value={task} onChange={(e) => setTask(e.target.value)} />
        {err && <p role="alert" className="cn-error cn-error-in">{err}</p>}
        <div className="cn-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !task.trim()}>Hand over</Button></div>
      </form>
    </GlassOverlay>
  );
}
