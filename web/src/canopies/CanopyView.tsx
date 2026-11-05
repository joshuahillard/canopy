import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Send, Save } from 'lucide-react';
import { Button, IconButton, Segmented } from '../ui';
import { Menu } from '../ui/Menu';
import { Markdown } from '../markdown';
import { CanopyLogo } from './CanopyLogo';
import { dispatchCanopy, getMemory, getSoul, putSoul, sendCanopyMessage, useCanopyChat, whenLabel, type CanopySummary, type RunCard } from './api';

type Tab = 'chat' | 'soul' | 'memory';
type Item = { at: number; kind: 'user' | 'say'; key: string; text: string; from?: string } | { at: number; kind: 'run'; key: string; run: RunCard };

export function CanopyView({ canopy, all }: { canopy: CanopySummary; all: CanopySummary[] }) {
  const [tab, setTab] = useState<Tab>('chat');
  useEffect(() => setTab('chat'), [canopy.id]);
  const others = all.filter((c) => c.id !== canopy.id);
  const [handTo, setHandTo] = useState<string | null>(null);
  return (
    <div className="cn-view relative flex min-h-0 min-w-0 flex-1 flex-col text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      <header className="cn-head">
        <CanopyLogo color={canopy.color} size={28} />
        <div className="min-w-0 grow">
          <h1 className="cn-title">{canopy.name}</h1>
          <p className="cn-meta">One ongoing chat, habit runs inline</p>
        </div>
        <span className="cn-chip" data-testid="canopy-state"><span className={`cn-dot${canopy.busy ? ' is-busy' : ''}`} />{canopy.busy ? 'Running now' : 'Idle'}</span>
        <Segmented<Tab> label="Canopy view" value={tab} onChange={setTab} options={[{ value: 'chat', label: 'Chat' }, { value: 'soul', label: 'Soul' }, { value: 'memory', label: 'Memory' }]} />
        {others.length > 0 && (
          <Menu label="Hand to another Canopy" title="Hand to" width={220}
            trigger={<span className="cn-hand"><ArrowRight size={16} />Hand to</span>}
            entries={[{ heading: 'Hand to' }, ...others.map((c) => ({ value: c.id, label: c.name, icon: <CanopyLogo color={c.color} size={16} /> }))]}
            onSelect={setHandTo} />
        )}
      </header>
      {tab === 'chat' && <ChatPane canopy={canopy} />}
      {tab === 'soul' && <SoulPane id={canopy.id} />}
      {tab === 'memory' && <MemoryPane id={canopy.id} />}
      {handTo && <HandTo from={canopy} to={others.find((c) => c.id === handTo)!} onClose={() => setHandTo(null)} />}
    </div>
  );
}

function ChatPane({ canopy }: { canopy: CanopySummary }) {
  const [chat, reload] = useCanopyChat(canopy.id);
  const [text, setText] = useState('');
  const [error, setError] = useState('');
  const [sending, setSending] = useState(false);
  const end = useRef<HTMLDivElement>(null);
  const items = useMemo<Item[]>(() => {
    if (!chat) return [];
    const ev: Item[] = chat.events.flatMap((e, i): Item[] => (e.type === 'user' || e.type === 'assistant_text') && e.text?.trim()
      ? [{ at: Date.parse(e.ts ?? '') || 0, kind: e.type === 'user' ? 'user' : 'say', key: `e${e.seq ?? i}`, text: e.text, from: e.from }] : []);
    const runs: Item[] = chat.runs.map((r) => ({ at: Date.parse(r.startedAt) || 0, kind: 'run', key: r.sessionId, run: r }));
    return [...ev, ...runs].sort((a, b) => a.at - b.at);
  }, [chat]);
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }); }, [items.length]);
  const newest = chat?.runs[0]?.sessionId;
  const send = async () => {
    if (!text.trim() || sending) return;
    setSending(true); setError('');
    const r = await sendCanopyMessage(canopy.id, text);
    setSending(false);
    if (!r.ok) { setError(r.error ?? 'Could not send'); return; }
    setText('');
    await reload();
  };
  return (
    <>
      <div className="cn-scroll">
        <div className="cn-msgs">
          {chat && items.length === 0 && <p className="cn-meta">No messages yet. Say something to {canopy.name}.</p>}
          {items.map((it) => it.kind === 'run' ? (
            <div key={it.key} id={`cn-run-${it.key}`} className="cg-glass cn-run">
              <div className="cn-run-head">
                <span className={`cn-dot${canopy.busy && it.key === newest ? ' is-busy' : ''}`} />
                <span className="cn-title">{it.run.title}</span>
                <span className="cn-chip">habit</span>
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
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); void send(); } }} />
        <IconButton type="submit" icon={Send} label="Send" disabled={sending || !text.trim()} />
      </form>
    </>
  );
}

function SoulPane({ id }: { id: string }) {
  const [saved, setSaved] = useState<string | null>(null);
  const [text, setText] = useState('');
  const [msg, setMsg] = useState('');
  useEffect(() => {
    setSaved(null); setMsg('');
    void getSoul(id).then((r) => { if (r.ok && r.data) { setSaved(r.data.text); setText(r.data.text); } else setMsg(r.error ?? 'SOUL.md could not be read.'); });
  }, [id]);
  const save = async () => {
    const r = await putSoul(id, text);
    if (r.ok) { setSaved(text); setMsg('Saved. The previous version is kept next to it as a .bak file.'); } else setMsg(r.error ?? 'Could not save');
  };
  return (
    <div className="cn-scroll">
      <div className="cn-msgs">
        <div className="cn-pane-head"><span className="cn-title">SOUL.md</span><span className="grow" /><Button variant="primary" icon={Save} disabled={saved === null || text === saved} onClick={save}>Save</Button></div>
        <textarea className="st-input cn-soul" value={text} aria-label="SOUL.md" spellCheck={false} disabled={saved === null} onChange={(e) => setText(e.target.value)} />
        {msg && <p className="cn-meta" role="status">{msg}</p>}
      </div>
    </div>
  );
}

function MemoryPane({ id }: { id: string }) {
  const [files, setFiles] = useState<{ path: string; text: string | null }[] | null>(null);
  useEffect(() => { setFiles(null); void getMemory(id).then((r) => setFiles(r.data?.files ?? [])); }, [id]);
  return (
    <div className="cn-scroll">
      <div className="cn-msgs">
        {files?.length === 0 && <p className="cn-meta">No memory files for this Canopy.</p>}
        {files?.map((f) => (
          <section key={f.path} className="cg-glass cn-run">
            <span className="cn-title">{f.path.split(/[\\/]/).pop()}</span>
            <span className="cn-meta">{f.path}</span>
            {f.text === null ? <p className="cn-meta">This file could not be read.</p> : <Markdown text={f.text} />}
          </section>
        ))}
      </div>
    </div>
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
    <div className="cn-scrim" role="presentation" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <form role="dialog" aria-label={`Hand to ${to.name}`} className="cg-glass cn-hand-sheet" onSubmit={(e) => { e.preventDefault(); void go(); }} onKeyDown={(e) => { if (e.key === 'Escape') onClose(); }}>
        <div className="cn-pane-head"><CanopyLogo color={to.color} size={20} /><span className="cn-title">Hand to {to.name}</span></div>
        <textarea autoFocus className="st-input cn-task" rows={4} placeholder={`What should ${to.name} do?`} aria-label="Task" value={task} onChange={(e) => setTask(e.target.value)} />
        {err && <p role="alert" className="cn-error">{err}</p>}
        <div className="cn-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !task.trim()}>Hand over</Button></div>
      </form>
    </div>
  );
}
