import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Send, Square, X } from 'lucide-react';
import { Button, IconButton } from './ui';
import { useReducedMotionLive } from './ui/motion';
import { COMMAND_EVENT } from './useShortcuts';
import { SessionPickers } from './NewSession';
import { useSlashPrompts } from './qol/SlashPrompts';
import { useFileMentions } from './qol/FileMentions';
import { ComposerDuck, useDuckColor } from './mascot/Duck';
import { liveKey, transferSession, updateSession, type LiveSessionInfo, type PermissionMode } from './api';
import { engineOf } from './models';
import type { PendingPermission, SessionHandle } from './useSession';

export const errorText = (e: unknown) => e instanceof Error ? e.message : String(e);

export function PermissionCard({ pending, onAnswer }: { pending: PendingPermission; onAnswer: SessionHandle['answer'] }) {
  const [answering, setAnswering] = useState(false);
  const answer = async (allow: boolean) => {
    setAnswering(true);
    try { await onAnswer(allow); } finally { setAnswering(false); }
  };
  return <section aria-label="Permission request" className="mb-3 ml-auto max-w-sm rounded-[var(--radius-s)] border border-border bg-raised p-3 text-[13px]">
    <p className="break-words text-text">{pending.reason || `${pending.toolName} needs your permission.`}</p>
    <details className="mt-1 text-text-2"><summary className="cursor-pointer py-1">{pending.toolName} details</summary>
      <pre className="max-h-40 overflow-auto whitespace-pre-wrap break-words text-xs">{JSON.stringify(pending.input, null, 2)}</pre>
    </details>
    <div className="mt-2 flex justify-end gap-2">
      <Button variant="primary" disabled={answering} onClick={() => void answer(true)}>Allow</Button>
      <Button disabled={answering} onClick={() => void answer(false)}>Deny</Button>
    </div>
  </section>;
}

export function Composer({ liveId, cwd, info, handle, active, refresh, text, setText, textarea, mascot, busy }: {
  cwd?: string; mascot: boolean; busy: boolean;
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
  const duckEl = duckLive && mascot && <ComposerDuck busy={busy} color={duck.color} swatch={duck.swatch} reduced={reduced || document.documentElement.classList.contains('nk-reduce-motion')} onGone={() => setDuckLive(false)} />;
  const mentions = useFileMentions(text, setText, textarea, info?.cwd ?? cwd);
  const submit = () => {
    if (!liveId || !text.trim() || saving) return;
    handle.send(text);
    setText('');
  };
  const actions = useRef({ submit, handle });
  actions.current = { submit, handle };
  useEffect(() => {
    if (!active) return;
    const onCommand = (event: Event) => {
      const detail = (event as CustomEvent<{ id?: string; action?: string }>).detail;
      const name = (detail?.id ?? detail?.action ?? '').replace(/^session\./, '');
      if (name === 'send') actions.current.submit();
      if (name === 'stop' && actions.current.handle.busy) void actions.current.handle.stop();
      if (name === 'focusComposer') textarea.current?.focus();
    };
    window.addEventListener(COMMAND_EVENT, onCommand);
    return () => window.removeEventListener(COMMAND_EVENT, onCommand);
  }, [active]);
  // Switching the model or the account always hands the chat off: this chat stops and a new one picks up the conversation.
  const handOff = async (next: { model: string; account?: string }) => {
    if (!liveId || saving) return;
    setSaving(true); setError('');
    try {
      const { id } = await transferSession(liveId, { model: next.model || 'claude-opus-5-5', ...(next.account ? { account: next.account } : {}) });
      window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: liveKey(id) }));
    } catch (e) { setError(`Could not hand off: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  const choose = async (patch: { mode: PermissionMode }) => {
    if (!liveId || saving) return;
    setSaving(true); setError(''); setSaved(false);
    try {
      await updateSession(liveId, patch);
      refresh();
      setMode(patch.mode);
      setSaved(true);
    } catch (e) { setError(`Could not save choice: ${errorText(e)}`); }
    finally { setSaving(false); }
  };
  if (!liveId) return <div className="shrink-0 px-6 pb-4 pt-3">
    <div className="relative mx-auto flex max-w-[760px] flex-wrap items-center gap-3 border-t border-border pt-3 text-[13px] text-text-2">
      {duckEl}
      <p className="flex-1">Read only. This chat is running in another app (Claude Code or MonoCode).</p>
      <Button onClick={() => window.dispatchEvent(new CustomEvent('canopy:new-chat', { detail: { cwd } }))}>Start a Canopy chat in this folder</Button>
    </div>
  </div>;
  // The scroller reaches 120px up over the chat, click-through, so the duck's head and flight stay inside it.
  return <div className="pointer-events-none -mt-[120px] min-h-0 overflow-y-auto px-6 pb-4 pt-[132px]">
    <div className="pointer-events-auto mx-auto max-w-[760px] text-[14px]">
      {handle.pending && <PermissionCard key={handle.pending.requestId} pending={handle.pending} onAnswer={handle.answer} />}
      {handle.queue.length > 0 && <div aria-label="Queued messages" className="mb-2 text-[13px] text-text-2">
        {handle.queue.map((q, i) => <div key={i} className="flex items-center gap-2 py-1"><span className="min-w-0 flex-1 truncate">Queued: {q}</span><IconButton icon={X} label={`Remove queued message ${i + 1}`} onClick={() => handle.unqueue(i)} /></div>)}
      </div>}
      <div className="cg-glass cg-composer relative rounded-[var(--radius-m)] p-3 transition-[border-color]">
        {slash.menu}{mentions.menu}
        {duckEl}
        <textarea ref={textarea} data-composer {...mentions.props} {...mentions.aria} rows={2} value={text} onChange={(e) => setText(e.target.value)} aria-label="Message Canopy" placeholder="Message Canopy. Type / for saved prompts, @ for files" {...slash.aria}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || slash.onKeyDown(e) || mentions.onKeyDown(e)) return;
            // Up in an empty box brings back your last message to edit and send again, like a terminal.
            if (e.key === 'ArrowUp' && !text && !e.altKey && !e.ctrlKey && !e.metaKey) {
              // A queued message is the newest one you wrote; take it back out of the queue to edit it.
              if (handle.queue.length) { e.preventDefault(); setText(handle.queue[handle.queue.length - 1]); handle.unqueue(handle.queue.length - 1); return; }
              const last = [...handle.items].reverse().find((i) => i.kind === 'user');
              if (last?.kind === 'user' && last.text) { e.preventDefault(); setText(last.text); return; }
            } if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submit(); } }}
          className="block min-h-12 w-full resize-none overflow-hidden border-0 bg-transparent text-[14px] leading-[1.6] text-text placeholder:text-text-2" />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-2">
          <SessionPickers model={model} mode={mode} account={info?.account} disabled={saving || !info} onModel={(value) => { if (value !== model) void handOff({ model: value, ...(engineOf(value) === engineOf(model) && info?.account ? { account: info.account } : {}) }); }} onMode={(value) => void choose({ mode: value })}
            onAccount={(account) => { if (account !== (info?.account ?? engineOf(model))) void handOff({ model, account }); }} />
          <div className="ml-auto flex items-center gap-2">
            {slash.saveButton}
            {handle.busy && <Button icon={Square} onClick={() => void handle.stop()}>Stop</Button>}
            <Button icon={Send} variant="primary" disabled={!text.trim() || saving} onClick={submit}>Send</Button>
          </div>
        </div>
      </div>
      {slash.dialog}
      {(saving || saved) && <p role="status" className="mt-2 text-xs text-text-2">{saving ? 'Saving choice…' : 'Applies to the next turn.'}</p>}
      {(error || handle.error) && <p role="alert" className="mt-2 text-[13px] text-stale">{error || handle.error}</p>}
    </div>
  </div>;
}

