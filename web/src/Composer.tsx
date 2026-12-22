import { useEffect, useLayoutEffect, useRef, useState, type DragEvent, type RefObject } from 'react';
import { CornerDownRight, ListPlus, Paperclip, Square, X } from 'lucide-react';
import { Button, IconButton, GlassOverlay } from './ui';
import { ComposerAttachments } from './ComposerAttachments';
import { useAttachments } from './useAttachments';
import { useReducedMotionLive } from './ui/motion';
import { COMMAND_EVENT } from './useShortcuts';
import { composing } from './shortcuts';
import { TEAM } from './team';
import { SessionPickers } from './NewSession';
import { useSlashPrompts } from './qol/SlashPrompts';
import { useFileMentions } from './qol/FileMentions';
import { ComposerDuck, useDuckColor } from './mascot/Duck';
import { liveKey, transferSession, updateSession, type Effort, type LiveSessionInfo, type PermissionMode } from './api';
import { contextWindowOf, engineOf } from './models';
import { ContextMeter } from './ContextMeter';
import { SendButton } from './SendButton';
import { readSettings } from './Settings';
import { hostLabel, localHost } from './machines';
import { openTerminal, resumeCommand } from './terminal/requests';
import type { SessionHandle } from './useSession';

export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export function Composer({ liveId, cwd, host, info, handle, active, refresh, text, setText, textarea, mascot, busy, resume }: {
  cwd?: string; host?: string; mascot: boolean; busy: boolean;
  /** The terminal chat's engine session, so it can be resumed in Canopy's terminal. */
  resume?: { id: string; model: string | null };
  liveId: string | null; info: LiveSessionInfo | null; handle: SessionHandle; active: boolean; refresh: () => void;
  text: string; setText: (text: string) => void; textarea: RefObject<HTMLTextAreaElement | null>;
}) {
  const model = info?.model ?? '';
  const [mode, setMode] = useState<PermissionMode | ''>(info?.mode ?? '');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);
  useEffect(() => { setMode(info?.mode ?? ''); }, [info?.mode]);
  useLayoutEffect(() => {
    const el = textarea.current;
    if (el) { el.style.height = 'auto'; el.style.height = `${el.scrollHeight}px`; }
  }, [text]);
  const slash = useSlashPrompts(text, setText, textarea);
  const duck = useDuckColor(info?.cwd ?? cwd, info?.host);
  const reduced = useReducedMotionLive();
  // The duck stays mounted after the turn ends until it has flown off.
  const [duckLive, setDuckLive] = useState(false);
  useEffect(() => { if (busy && mascot) setDuckLive(true); }, [busy, mascot]);
  const duckEl = duckLive && mascot && !handle.pending && <ComposerDuck busy={busy} color={duck.color} swatch={duck.swatch} reduced={reduced || document.documentElement.classList.contains('nk-reduce-motion')} onGone={() => setDuckLive(false)} />;
  const mentions = useFileMentions(text, setText, textarea, info?.cwd ?? cwd);
  const att = useAttachments(liveId ?? '_draft');
  const fileRef = useRef<HTMLInputElement>(null);
  const [dropOver, setDropOver] = useState(false);
  const steerDefault = readSettings().busySend === 'steer';
  const attOk = !att.busy && !att.hasError && att.items.every((i) => i.state === 'ready');
  const outMsg = () => ({ text: text.trim(), attachments: att.readyIds(), attachmentMeta: att.readyMeta });
  const fingerprint = () => `${text.trim()}\0${att.readyIds().join(',')}`;
  const sentFp = useRef<string | null>(null);
  useEffect(() => { sentFp.current = null; }, [text, att.readyIds().join(',')]);
  const canSubmit = attOk && (text.trim() || att.readyIds().length > 0);
  const submit = (other = false) => {
    if (!liveId || !canSubmit || saving || sentFp.current === fingerprint()) return;
    sentFp.current = fingerprint();
    const msg = outMsg();
    if (handle.busy && steerDefault !== other) handle.steer(msg); else handle.send(msg);
    setText('');
    att.clearReady();
  };
  const ended = TEAM && info?.status === 'ended';
  const lastResult = [...handle.items].reverse().find((i) => i.kind === 'result' && i.contextTokens);
  const actions = useRef({ submit, handle });
  actions.current = { submit, handle };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      const name = (detail?.id ?? detail?.action ?? '').replace(/^session\./, '');
      if (name === 'send') actions.current.submit();
      if (name === 'stop' && actions.current.handle.busy) { if (TEAM) setAskEnd(true); else void actions.current.handle.stop(); }
      if (name === 'focusComposer') textarea.current?.focus();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active]);
  // A model from the same engine switches in place. Another engine or account hands the chat off: this chat stops and a new one picks up the conversation.
  const [askEnd, setAskEnd] = useState(false);
  const [askHandOff, setAskHandOff] = useState<{ model: string; account?: string } | null>(null);
  const openLiveId = useRef(liveId);
  useEffect(() => { openLiveId.current = liveId; return () => { openLiveId.current = null; }; }, [liveId]);
  const handOff = async (next: { model: string; account?: string }) => {
    if (!liveId || saving) return;
    setSaving(true); setError('');
    try {
      const { id } = await transferSession(liveId, { model: next.model || 'claude-opus-5-5', ...(next.account ? { account: next.account } : {}) });
      if (openLiveId.current !== liveId) return;
      window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: { key: liveKey(id), justCreated: true } }));
    } catch (e) { setError(`Could not hand off: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  const choose = async (patch: { model?: string; mode?: PermissionMode; effort?: Effort; fast?: boolean }) => {
    if (!liveId || saving) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      await updateSession(liveId, patch);
      refresh();
      if (patch.mode) setMode(patch.mode);
      setSaved(true);
    } catch (e) { setError(`Could not save choice: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  if (!liveId) return <div className="pointer-events-none -mt-[120px] min-h-0 overflow-y-auto px-6 pb-4 pt-[132px]">
    <div className="cg-glass-sm pointer-events-auto relative mx-auto flex max-w-[var(--chat-col)] items-center gap-3 rounded-[var(--r-card)] px-3 py-2 text-[length:var(--fs-body)] text-text">
      {duckEl}
      <p className="min-w-0 flex-1">Started in a terminal{host ? ` on ${hostLabel(host)}` : ''}, so Canopy can read this chat but not answer it. Resume it in Canopy's terminal, or continue in a new chat here.</p>
      {resume && (!host || host === localHost()) && <Button onClick={() => openTerminal({ cwd, command: resumeCommand(resume) })}>Resume in terminal</Button>}
      <Button onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd } }))}>New chat here</Button>
    </div>
  </div>;
  // The scroller reaches 120px up over the chat, click-through, so the duck's head and flight stay inside it.
  return <div className="pointer-events-none -mt-[120px] min-h-0 overflow-y-auto px-6 pb-4 pt-[132px]">
    <div className="pointer-events-auto mx-auto max-w-[var(--chat-col)] text-[length:var(--fs-title)]">
      {handle.queue.length > 0 && <div aria-label="Queued messages" className="mb-2 text-[length:var(--fs-body)] text-text">
        {handle.queue.map((q, i) => <div key={i} className="flex items-center gap-2 py-1">
          <span className="min-w-0 flex-1 truncate">Queued: {q.text || (q.attachmentMeta?.length ? `(${q.attachmentMeta.length} files)` : q.attachments.length ? `(${q.attachments.length} files)` : '')}{q.attachments.length > 0 && q.text ? ` · ${q.attachments.length} attached` : ''}</span>
          <Button variant="ghost" onClick={() => { if (handle.unqueue(i, q.text)) handle.steer({ text: q.text, attachments: q.attachments, attachmentMeta: q.attachmentMeta }); }}>Steer now</Button>
          <IconButton icon={X} label={`Remove queued message ${i + 1}`} onClick={() => handle.unqueue(i, q.text)} /></div>)}
      </div>}
      <ComposerAttachments placement="outside" items={att.items} alert={att.alert} onRemove={att.remove} onRetry={att.retry} cursorImageWarning={engineOf(model) === 'cursor' && att.items.some((i) => i.kind === 'image' && i.state === 'ready')} />
      <div className={`cg-glass cg-composer aw-composer relative rounded-[var(--radius-m)] p-3 transition-[border-color] ${dropOver ? 'aw-att-drop' : ''}`}
        onDragOver={(e: DragEvent) => { if (e.dataTransfer.types.includes('Files')) { e.preventDefault(); setDropOver(true); } }}
        onDragLeave={() => setDropOver(false)}
        onDrop={(e: DragEvent) => { e.preventDefault(); setDropOver(false); if (e.dataTransfer.files.length) void att.addFiles(e.dataTransfer.files); }}>
        <div className="aw-att-drop-hint">Drop files to attach</div>
        {slash.menu}{mentions.menu}
        {duckEl}
        <ComposerAttachments placement="inside" items={att.items} alert={att.alert} onRemove={att.remove} onRetry={att.retry} cursorImageWarning={engineOf(model) === 'cursor' && att.items.some((i) => i.kind === 'image' && i.state === 'ready')} />
        <input ref={fileRef} type="file" className="sr-only" multiple onChange={(e) => { if (e.target.files?.length) void att.addFiles(e.target.files); e.target.value = ''; }} />
        <textarea ref={textarea} data-composer {...mentions.props} {...mentions.aria} rows={2} value={text} onChange={(e) => setText(e.target.value)} onPaste={att.onPaste} aria-label="Message Canopy" disabled={ended} placeholder={ended ? 'This chat has ended.' : 'Message Canopy. / prompts, @ files'} {...slash.aria}
          onKeyDown={(e) => {
            if (composing(e.nativeEvent) || slash.onKeyDown(e) || mentions.onKeyDown(e)) return;
            if (e.key === 'ArrowUp' && !text && !att.items.length && !e.altKey && !e.ctrlKey && !e.metaKey) {
              if (handle.queue.length) {
                e.preventDefault();
                const q = handle.queue[handle.queue.length - 1];
                setText(q.text);
                att.restoreMeta(q.attachmentMeta ?? []);
                handle.unqueue(handle.queue.length - 1, q.text);
                return;
              }
              const last = [...handle.items].reverse().find((i) => i.kind === 'user');
              if (last?.kind === 'user' && last.text) { e.preventDefault(); setText(last.text); return; }
            } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          className="block min-h-12 w-full resize-none overflow-hidden border-0 bg-transparent text-[length:var(--fs-title)] leading-[1.6] text-text placeholder:text-text-2" />
        <div className="mt-2">
          <SessionPickers model={model} mode={mode} account={info?.account} disabled={TEAM || saving || !info} host={info?.host} cwd={info?.cwd ?? cwd} onModel={(value) => { if (value === model) return; if (engineOf(value) === engineOf(model)) void choose({ model: value }); else setAskHandOff({ model: value }); }} onMode={(value) => void choose({ mode: value })} effort={info?.effort} fast={info?.fast} onEffort={(effort) => void choose({ effort })} onFast={(fast) => void choose({ fast })}
            onAccount={(account) => { if (account !== (info?.account ?? engineOf(model))) setAskHandOff({ model, account }); }}
            lead={<>{!ended && <IconButton icon={Paperclip} label="Attach files" onClick={() => fileRef.current?.click()} />}{!TEAM && slash.saveButton}</>}
            trail={<>
              <ContextMeter used={lastResult?.kind === 'result' ? lastResult.contextTokens ?? 0 : 0} window={(lastResult?.kind === 'result' && lastResult.contextWindow) || contextWindowOf(model)} />
              {handle.busy && <IconButton icon={Square} label={TEAM ? 'End chat' : 'Stop'} onClick={() => (TEAM ? setAskEnd(true) : void handle.stop())} />}
              {handle.busy && !TEAM && <IconButton icon={steerDefault ? ListPlus : CornerDownRight} label={steerDefault ? 'Queue' : 'Steer'} title={steerDefault ? 'Queue: runs after this turn' : 'Steer: interrupts now'} disabled={!canSubmit || saving} onClick={() => submit(true)} />}
              <SendButton disabled={!canSubmit || saving || ended} label={handle.busy && !TEAM ? (steerDefault ? 'Steer' : 'Queue') : 'Send'} title={handle.busy && !TEAM ? (steerDefault ? 'Steer: interrupts now' : 'Queue: runs after this turn') : undefined} onClick={() => submit()} />
            </>} />
        </div>
      </div>
      {slash.dialog}
      {ended && <p role="status" className="mt-2 text-[length:var(--fs-meta)] text-text">This chat has ended. Start a new chat to keep going.</p>}
      <GlassOverlay open={askEnd} onClose={() => setAskEnd(false)} labelledBy="end-title" className="p-4">
        <h2 id="end-title" className="mb-2 text-[length:var(--fs-title)] font-medium">End this chat?</h2>
        <p className="mb-4 text-[length:var(--fs-body)] text-text">The chat and its sandbox end and cannot be resumed.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setAskEnd(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => { setAskEnd(false); void handle.stop(); }}>End chat</Button>
        </div>
      </GlassOverlay>
      <GlassOverlay open={!!askHandOff} onClose={() => setAskHandOff(null)} labelledBy="handoff-title" className="p-4">
        <h2 id="handoff-title" className="mb-2 text-[length:var(--fs-title)] font-medium">Switch and continue in a new chat?</h2>
        <p className="mb-4 text-[length:var(--fs-body)] text-text">This chat stops{handle.busy ? ' mid-turn, because it is working right now' : ''}, and a new chat continues it with your choice.</p>
        <div className="flex justify-end gap-2">
          <Button onClick={() => setAskHandOff(null)}>Cancel</Button>
          <Button variant="primary" onClick={() => { const next = askHandOff; setAskHandOff(null); if (next) void handOff(next); }}>Switch</Button>
        </div>
      </GlassOverlay>
      {(saving || saved) && <p role="status" className="mt-2 text-[length:var(--fs-meta)] text-text">{saving ? 'Saving choice…' : 'Applies to the next turn.'}</p>}
      {(error || handle.error) && <p role="alert" className="mt-2 text-[length:var(--fs-body)] text-stale">{error || handle.error}</p>}
    </div>
  </div>;
}

