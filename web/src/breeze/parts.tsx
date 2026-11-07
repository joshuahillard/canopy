import { useCallback, useEffect, useRef, useState } from 'react';
import { Copy, HardDriveDownload, HelpCircle, KanbanSquare, Lightbulb, ListTodo, Loader2, MessageSquare, MessageSquarePlus, Mic, MicOff, Square, SquareCheck, StickyNote, Trash2 } from 'lucide-react';
import { Button, IconButton } from '../ui';
import { clock, KIND_LABEL, mb, type BreezeStatus, type Entry, type Item, type Kind } from './api';
import { micErrorText, startRecording, type Recording } from './recorder';

export const KIND_ICON: Record<Kind, typeof Mic> = { task: ListTodo, idea: Lightbulb, note: StickyNote, question: HelpCircle };

type Phase = 'idle' | 'starting' | 'recording' | 'working';

const MAX_SECONDS = 30 * 60; // the server takes about 34 minutes of audio; stop before that

/** Record, stop, upload. A recording the server did not take is kept for another try or to save. */
export function useRecorder(os: BreezeStatus['os'] | undefined, upload: (wav: Blob) => Promise<Entry | null>, onDone: (e: Entry) => void) {
  const [phase, setPhase] = useState<Phase>('idle');
  const [elapsed, setElapsed] = useState(0);
  const [level, setLevel] = useState(0);
  const [micError, setMicError] = useState('');
  const [kept, setKept] = useState<Blob | null>(null);
  const rec = useRef<Recording | null>(null);
  const alive = useRef(true);
  useEffect(() => { alive.current = true; return () => { alive.current = false; rec.current?.cancel(); rec.current = null; }; }, []);

  const send = useCallback(async (wav: Blob) => {
    setPhase('working');
    const entry = await upload(wav);
    if (!alive.current) return;
    setPhase('idle');
    setLevel(0);
    setKept(entry ? null : wav);
    if (entry) onDone(entry);
  }, [upload, onDone]);

  const stop = useCallback(async () => {
    const r = rec.current;
    if (!r) return;
    rec.current = null;
    setPhase('working');
    const { wav, seconds } = await r.stop();
    if (seconds < 0.5) { setPhase('idle'); setMicError('That recording was too short. Hold on a moment longer before you stop.'); return; }
    await send(wav);
  }, [send]);
  const stopRef = useRef(stop);
  stopRef.current = stop;

  useEffect(() => {
    if (phase !== 'recording') return;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const s = (performance.now() - t0) / 1000;
      setElapsed(s);
      setLevel(rec.current?.level() ?? 0);
      if (s >= MAX_SECONDS) { void stopRef.current(); return; }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const start = useCallback(async () => {
    setMicError('');
    setPhase('starting');
    try {
      const r = await startRecording();
      // The page closed while the mic was starting: release it.
      if (!alive.current) { r.cancel(); return; }
      rec.current = r;
      setElapsed(0);
      setPhase('recording');
    } catch (e) {
      setMicError(micErrorText(e instanceof DOMException ? e.name : '', os ?? 'other'));
      setPhase('idle');
    }
  }, [os]);

  return {
    phase, elapsed, level, micError, kept,
    retry: () => { if (kept) void send(kept); },
    discard: () => setKept(null),
    toggle: () => (phase === 'recording' ? stop() : phase === 'idle' ? start() : undefined),
  };
}

/** The round record control. Its ring follows the input level while recording. */
export function RecordButton({ phase, level, disabled, onClick }: { phase: Phase; level: number; disabled?: boolean; onClick: () => void }) {
  const label = phase === 'recording' ? 'Stop and transcribe' : phase === 'working' ? 'Transcribing' : phase === 'starting' ? 'Starting the microphone' : 'Start recording';
  const Icon = phase === 'recording' ? Square : phase === 'working' || phase === 'starting' ? Loader2 : Mic;
  return (
    <button type="button" className={`bz-rec${phase === 'recording' ? ' is-live' : ''}`} aria-label={label} title={label}
      disabled={disabled || phase === 'working' || phase === 'starting'} onClick={onClick} style={{ ['--bz-level' as string]: level.toFixed(3) }}>
      <span className="bz-rec-ring" aria-hidden />
      <Icon size={26} className={phase === 'working' || phase === 'starting' ? 'bz-spin' : undefined} />
    </button>
  );
}

export function phaseText(phase: Phase, elapsed: number) {
  if (phase === 'recording') return `Recording ${clock(elapsed)}`;
  if (phase === 'working') return 'Transcribing on this computer';
  if (phase === 'starting') return 'Starting the microphone';
  return 'Press to record';
}

/** What stops Breeze from recording yet: no engine, no model, or the OS mic switch. Null when ready. */
export function SetupNotice({ status, onDownload, onMicSettings }: { status: BreezeStatus; onDownload: () => void; onMicSettings: () => void }) {
  const { engine, model, mic } = status;
  if (!engine.ready) {
    return <Notice icon={MicOff} title="Speech engine missing">This copy of Canopy has no whisper-cli. Install a desktop build that includes Breeze, or run <code>node deploy/build-whisper.mjs</code> in the repo.</Notice>;
  }
  if (!model.ready) {
    const d = model.download;
    const pct = d ? Math.floor((d.got / d.total) * 100) : 0;
    return (
      <Notice icon={HardDriveDownload} title={d && !d.error ? `Downloading the speech model, ${pct}%` : 'Download the speech model'}
        action={d && !d.error ? undefined : <Button variant="primary" icon={HardDriveDownload} onClick={onDownload}>{d?.error ? 'Try again' : `Download ${mb(model.size)}`}</Button>}>
        {d?.error ? <>The download stopped: {d.error}</> : <>Breeze turns speech into text on this computer with Whisper large-v3 turbo. The model downloads once ({mb(model.size)}) into <code>{model.folder}</code>. Audio never leaves this computer. The text is sent to Claude to sort it into items.</>}
        {d && !d.error && <span className="bz-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${pct}%` }} /></span>}
      </Notice>
    );
  }
  if (mic === 'blocked') {
    return (
      <Notice icon={MicOff} title="Windows is blocking the microphone" tone="warn" action={<Button onClick={onMicSettings}>Open microphone settings</Button>}>
        Turn on <b>Microphone access</b> and <b>Let desktop apps access your microphone</b> in Settings &gt; Privacy &amp; security &gt; Microphone. Breeze checks again when you come back.
      </Notice>
    );
  }
  return null;
}

function Notice({ icon: Icon, title, children, action, tone }: { icon: typeof Mic; title: string; children: React.ReactNode; action?: React.ReactNode; tone?: 'warn' }) {
  return (
    <div className={`bz-notice cg-glass-sm${tone === 'warn' ? ' is-warn' : ''}`} role={tone === 'warn' ? 'alert' : 'status'}>
      <Icon size={18} className="bz-notice-icon" />
      <div className="min-w-0 flex-1">
        <p className="bz-notice-title">{title}</p>
        <p className="bz-notice-body">{children}</p>
      </div>
      {action}
    </div>
  );
}

/** What an item row can do. Board actions are left out when no vault is set up. */
export interface ItemActions { startChat: (n: number) => void; openChat: (id: string) => void; addToBoard?: (n: number) => void; openCard: (path: string) => void }

export function ItemRow({ item, n, actions }: { item: Item; n: number; actions: ItemActions }) {
  const Icon = KIND_ICON[item.kind];
  return (
    <li className={`bz-item bz-kind-${item.kind}`}>
      <Icon size={16} className="bz-item-icon" aria-label={KIND_LABEL[item.kind]} />
      <span className="bz-item-body">
        <span className="bz-item-text">{item.text}</span>
        {(item.chat || item.card) && (
          <span className="bz-links">
            {item.chat && <button type="button" className="bz-chip" onClick={() => actions.openChat(item.chat!)}><MessageSquare size={12} /> Chat</button>}
            {item.card && <button type="button" className="bz-chip" onClick={() => actions.openCard(item.card!)}><SquareCheck size={12} /> On the Board</button>}
          </span>
        )}
      </span>
      <span className="bz-item-actions cg-glass-sm">
        <IconButton icon={Copy} label="Copy" onClick={() => void navigator.clipboard?.writeText(item.text)} />
        {!item.chat && <IconButton icon={MessageSquarePlus} label="Start a chat for this" onClick={() => actions.startChat(n)} />}
        {!item.card && actions.addToBoard && <IconButton icon={KanbanSquare} label="Add to Board" onClick={() => actions.addToBoard!(n)} />}
      </span>
    </li>
  );
}

/** Sorting state for one entry: spinner, error with retry, or nothing when items are in. */
export function SortState({ entry, onRetry }: { entry: Entry; onRetry: () => void }) {
  if (entry.sortError) return <p className="bz-sort-error" role="alert">{entry.sortError} <button type="button" className="bz-link" onClick={onRetry}>Try again</button></p>;
  if (entry.items === null) return <p className="bz-sorting" role="status"><Loader2 size={14} className="bz-spin" /> Sorting into items</p>;
  if (!entry.items.length) return <p className="bz-sorting">Nothing to sort in this one.</p>;
  return null;
}

export const when = (iso: string) => new Date(iso).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });
export const meta = (e: Entry) => `${clock(e.seconds)} of audio, transcribed in ${(e.tookMs / 1000).toFixed(1)} s`;

export function DeleteButton({ onDelete }: { onDelete: () => void }) {
  return <IconButton icon={Trash2} label="Delete recording" onClick={() => { if (window.confirm('Delete this recording and its items?')) onDelete(); }} />;
}
export function CopyAll({ entry }: { entry: Entry }) {
  const text = (entry.items ?? []).map((i) => `- ${KIND_LABEL[i.kind]}: ${i.text}`).join('\n') || entry.transcript;
  return <IconButton icon={Copy} label="Copy all items" onClick={() => void navigator.clipboard?.writeText(text)} />;
}
