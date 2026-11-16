import { useEffect, useMemo, useState } from 'react';
import { ArrowLeft, ExternalLink } from 'lucide-react';
import type { HookEvent, Session } from '../shared';
import { listEvents } from '../api';
import { editorUrl } from '../qol/fileChanges';
import { Markdown } from '../markdown';
import { VineLeaf } from './Vine';
import { COLOR, WORD } from './AgentList';
import { buildRecap, recapMark, type Recap } from './recapModel';

export const SHOW_RECAP = 'canopy:show-recap';
/** The chat whose recap was asked for while the panel was closed; the panel reads it when it mounts. */
export const recapRequest: { key: string | null } = { key: null };

export function requestRecap(sessionKey: string) {
  recapRequest.key = sessionKey;
  window.dispatchEvent(new CustomEvent(SHOW_RECAP, { detail: { sessionKey } }));
}

/** Every saved event for the chat, its workers' included (the shared chat history leaves those out). null while loading. */
function useRecapEvents(session: Session): { events: HookEvent[] | null; error: boolean } {
  const [fetched, setFetched] = useState<{ key: string; events: HookEvent[] | null; error: boolean } | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    (async () => {
      const all: HookEvent[] = [];
      let cursor = { since: new Date(0).toISOString(), offset: '0' };
      try {
        for (let page = 0; page < 50; page++) {
          const r = await listEvents(cursor, { session_id: session.session_id, host: session.host }, controller.signal);
          all.push(...r.events);
          if (r.events.length < 2000) break;
          cursor = r.cursor;
        }
        setFetched({ key: session.key, events: all, error: false });
      } catch {
        if (!controller.signal.aborted) setFetched({ key: session.key, events: null, error: true });
      }
    })();
    return () => controller.abort();
  }, [session.key, session.session_id, session.host, session.last_seen]);
  return fetched?.key === session.key ? { events: fetched.events, error: fetched.error } : { events: null, error: false };
}

function useRecap(session: Session): { recap: Recap | null; error: boolean } {
  const { events, error } = useRecapEvents(session);
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => { if (!document.hidden) setNow(Date.now()); }, 10_000);
    return () => clearInterval(timer);
  }, []);
  const mark = recapMark(session, now);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const recap = useMemo(() => (events ? buildRecap(session, events, now) : null), [mark, events]);
  return { recap, error };
}

const plural = (n: number, one: string, many = one + 's') => `${n} ${n === 1 ? one : many}`;

/** End-of-chat summary card. Renders nothing until the chat has a file change or an agent. */
export function RecapCard({ session, onOpenPanel }: { session: Session; onOpenPanel?: () => void }) {
  const { recap } = useRecap(session);
  if (!recap || (!recap.fileCount && !recap.agents.length)) return null;
  const codeFiles = recap.repos.reduce((n, r) => n + r.files.length, 0);
  const parts = [
    recap.docs.length ? plural(recap.docs.length, 'document') : null,
    codeFiles ? plural(codeFiles, 'file') : null,
    recap.agents.length ? plural(recap.agents.length, 'agent') : null,
    recap.open.length ? `${recap.open.length} still open` : null,
  ].filter(Boolean).join(' · ');
  const names = recap.docs.slice(0, 3).map((d) => d.name).join(', ');
  return <section aria-label="Chat recap" className="relative my-4 ml-[20px] rounded-[6px] border border-border px-3 py-2.5">
    <span aria-hidden className="absolute left-[-20px] top-[18px] h-0 w-0"><VineLeaf index={0} /></span>
    <div className="flex items-baseline gap-3">
      <span className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-text">What was done</span>
      <button type="button" className="shrink-0 text-[13px] text-text underline-offset-2 hover:underline" onClick={() => { onOpenPanel?.(); window.setTimeout(() => requestRecap(session.key), onOpenPanel ? 300 : 0); }}>Open recap</button>
    </div>
    <span className="mt-0.5 block text-[13px] text-text-3">{parts}</span>
    {names && <span className="mt-1 block truncate text-[13px] leading-[1.45] text-text-2">{names}{recap.docs.length > 3 ? `, and ${recap.docs.length - 3} more` : ''}</span>}
  </section>;
}

function Section({ title, count, children }: { title: string; count?: number; children: React.ReactNode }) {
  return <section className="mt-5 first:mt-0">
    <h3 className="pb-1.5 text-[13px] font-medium text-text-2">{title}{count !== undefined && <span className="text-text-3"> {count}</span>}</h3>
    {children}
  </section>;
}

const summaryCls = 'flex cursor-pointer items-baseline gap-3 rounded-[6px] px-3 py-2 text-left hover:bg-hover';

function PathLine({ path }: { path: string }) {
  return <span className="mt-1 flex items-center gap-2 px-3 text-[13px] text-text-3">
    <code className="min-w-0 flex-1 select-all break-all">{path}</code>
    <a className="inline-flex shrink-0 items-center gap-1 text-text-2 hover:text-text" href={editorUrl(path)}><ExternalLink size={13} aria-hidden />Open</a>
  </span>;
}

/** The full recap, laid out to read top to bottom. Replaces the tree in the panel. */
export function RecapView({ session, onBack }: { session: Session; onBack: () => void }) {
  const { recap, error } = useRecap(session);
  return <div className="flex h-full min-h-0 flex-col">
    <div className="shrink-0 border-b border-border px-2 py-1.5">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 rounded-[6px] px-2 py-1 text-[13px] text-text-2 hover:bg-hover hover:text-text"><ArrowLeft size={14} aria-hidden />Back to agents</button>
    </div>
    <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
      {error ? <p role="alert" className="text-[13px] text-text-2">Could not load this chat's history.</p>
        : !recap ? <p role="status" className="text-[13px] text-text-2">Loading recap</p>
        : <>
          <h2 className="text-[15px] font-medium leading-6 text-text">{recap.title ?? 'This chat'}</h2>
          <p className="mb-5 text-[13px] text-text-3">{[plural(recap.docs.length, 'document'), plural(recap.fileCount - recap.docs.length, 'file'), plural(recap.agents.length, 'agent')].join(' · ')}</p>
          <Section title="What changed">
            <p className="px-3 text-[13px] leading-[1.45] text-text-2">
              {recap.fileCount ? `Changed ${plural(recap.fileCount, 'file')}${recap.repos.length ? ` in ${recap.repos.map((r) => r.repo).join(', ')}` : ''}.` : 'No files were changed.'}
              {recap.agents.length ? ` ${plural(recap.agents.length, 'agent')} ran.` : ''}
            </p>
          </Section>
          <Section title="Documents" count={recap.docs.length}>
            {recap.docs.length === 0 ? <p className="px-3 text-[13px] text-text-3">No documents were written or changed.</p> : recap.docs.map((d) => <details key={d.path} className="mb-1">
              <summary className={summaryCls}>
                <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-text" title={d.path}>{d.name}</span>
                <span className="shrink-0 text-[13px] text-text-3">{[d.vault ? 'Vault note' : null, d.created ? 'New' : 'Changed', d.added || d.removed ? `+${d.added} -${d.removed}` : null].filter(Boolean).join(' · ')}</span>
              </summary>
              <PathLine path={d.path} />
              {d.preview ? <div className="mt-2 rounded-[6px] border border-border px-3 py-2 text-[13px]"><Markdown text={d.preview} /></div>
                : <p className="mt-1 px-3 text-[13px] text-text-3">No preview saved for this document.</p>}
            </details>)}
          </Section>
          <Section title="Files" count={recap.repos.reduce((n, r) => n + r.files.length, 0)}>
            {recap.repos.length === 0 ? <p className="px-3 text-[13px] text-text-3">No other files were changed.</p> : recap.repos.map((g) => <div key={g.repo} className="mb-2">
              <h4 className="px-3 pb-0.5 text-[13px] text-text-3">{g.repo}</h4>
              {g.files.map((f) => <details key={f.path} className="mb-1">
                <summary className={summaryCls}>
                  <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-text" title={f.path}>{f.path.slice(f.path.lastIndexOf('/') + 1)}</span>
                  <span className="shrink-0 text-[13px] text-text-3">{f.created ? 'New · ' : ''}{f.unknown ? 'diff partial' : `+${f.added} -${f.removed}`}</span>
                </summary>
                <PathLine path={f.path} />
                <div className="mt-2 text-[13px]"><Markdown text={f.markdown} /></div>
              </details>)}
            </div>)}
          </Section>
          <Section title="Agents" count={recap.agents.length}>
            {recap.agents.length === 0 ? <p className="px-3 text-[13px] text-text-3">No agents ran in this chat.</p> : <ul>
              {recap.agents.map((a, i) => <li key={a.id} className="relative px-3 py-2">
                <span aria-hidden className="absolute left-[-4px] top-[18px] h-0 w-0"><VineLeaf index={i} running={a.status === 'running'} failed={a.status === 'failed'} /></span>
                <span className="flex items-baseline gap-3">
                  <span className="min-w-0 flex-1 text-[14px] font-medium leading-5 text-text">{a.name}</span>
                  <span className="shrink-0 text-[13px]" style={{ color: COLOR[a.status] }}>{WORD[a.status]}</span>
                </span>
                <span className="block text-[13px] text-text-3">{[a.type, a.model].filter(Boolean).join(' · ')}</span>
                {a.reason && <span className="mt-0.5 block text-[13px] leading-[1.45] text-text-2">{a.reason}</span>}
              </li>)}
            </ul>}
          </Section>
          <Section title="Still open" count={recap.open.length}>
            {recap.open.length === 0 ? <p className="px-3 text-[13px] text-text-3">Nothing is open.</p> : <ul className="px-3 text-[13px] leading-[1.45] text-text-2">{recap.open.map((o) => <li key={o}>{o}</li>)}</ul>}
          </Section>
        </>}
    </div>
  </div>;
}
