import { useEffect, useRef, useState } from 'react';
import type { State } from './shared';
import type { CurrentTool, SessionStatus } from '../../shared/types';
import { plainChatTitle, sessionTitle } from './sessions';
import { liveKey } from './api';
import { chatAliases } from './chatKeys';
import type { LiveSessionInfo } from './api';
import { dashboardActivity, isWorking } from './numbers';
import { modelInfo, noteModel } from './models';
import { BrandLogo, logoFor } from './logos';
import type { ServerProject } from './projects/projects';

export interface Row {
  key: string; title: string; host: string; project: string; cwd: string;
  model: string | null; branch: string | null; tool: CurrentTool | null;
  status: SessionStatus; last: number; since: number; started: number; live?: LiveSessionInfo; archived?: boolean;
  /** No message from Josh yet; these stay out of the list and live in tabs. */
  empty?: boolean;
  /** A run started by a script (claude -p), not a chat Josh typed into. */
  headless?: boolean;
  /** Repo root the chat's content belongs to, and why the server matched it. */
  root?: string | null; why?: string | null;
  /** Connector account id the chat runs on; null is the default account, undefined is unknown. */
  account?: string | null;
}

export const baseName = (cwd: string) => cwd.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || cwd || 'Unknown project';
export const dayStart = (ms: number) => new Date(ms).setHours(0, 0, 0, 0);
export const DAY = 86400000;

type ListCtx = { lives: readonly { id: string; host?: string; claudeSessionId?: string | null }[]; sessions: Record<string, { key: string; host?: string; session_id?: string }> };

/** A chat the sidebar lists: it has a prompt or any activity, or it is the chat open now (by hook key or Canopy live key). */
export const isListed = (r: { key: string; empty?: boolean; live?: { id: string } }, openKey?: string | null, ctx?: ListCtx) => {
  if (!r.empty) return true;
  if (!openKey) return false;
  if (r.key === openKey || (!!r.live && liveKey(r.live.id) === openKey)) return true;
  return !!ctx && chatAliases(openKey, ctx.lives, ctx.sessions).includes(r.key);
};

export type ActivityChat = ReturnType<typeof dashboardActivity>['chats'][number];
/** Activity for the visible listed chats that have a working agent (parent or subagent) in the last 30 minutes, with its count.
 *  The sidebar's Working list and Home's headline both use this, so their chat counts match. */
export function workingChats(visible: { key: string; empty?: boolean; live?: { id: string }; status: string }[], chats: ActivityChat[], now: number, openKey?: string | null, ctx?: ListCtx) {
  const listed = new Set(visible.filter((r) => isListed(r, openKey, ctx)).map((r) => r.key));
  return chats.filter((c) => listed.has(c.key))
    .map((c) => ({ key: c.key, agents: [{ status: c.status, last_seen: new Date(c.last).toISOString() }, ...c.subagents].filter((w) => isWorking(w, now)).length }))
    .filter((c) => c.agents > 0);
}

/** The chat's first own prompt, so a fallback title stays put while later prompts arrive. */
const firstAsk = (s: State['sessions'][string]) => s.trail?.find((t) => t.kind === 'ask' && !t.agent_id && t.text && t.text !== 'Continuing')?.text;

export function mergeLive(state: State, lives: LiveSessionInfo[], titles: Record<string, string> = {}): Row[] {
  const statuses = new Map(dashboardActivity(state, lives).chats.map(chat => [chat.key, chat.status as SessionStatus]));
  const rows = new Map<string, Row>();
  const byClaudeId = new Map<string, string>();
  for (const s of Object.values(state.sessions)) {
    noteModel(s.model);
    const last = Date.parse(s.last_seen);
    rows.set(s.key, {
      key: s.key, title: plainChatTitle(titles[s.key] ?? sessionTitle({ ...s, ask: firstAsk(s) ?? s.ask })), host: s.host, project: s.content_project ?? s.project ?? 'Unknown project', cwd: s.cwd ?? '',
      model: s.model, branch: s.git_branch ?? null, tool: s.current_tool, status: (s as { flag?: string | null }).flag ? 'waiting' : statuses.get(s.key)!, last,
      since: Date.parse(s.ask_at ?? s.started) || last,
      started: Date.parse(s.started) || last,
      // Blank Stop messages (a hook round-trip test) are not activity; a tool call is, even without text.
      headless: !!(s as { headless?: boolean }).headless,
      root: s.content_root ?? null, why: s.project_why ?? null,
      account: (s as { account?: string | null }).account,
      empty: (s as { empty?: boolean }).empty ?? (!s.ask?.trim() && !s.trail.some((t) => t.kind !== 'start' && t.kind !== 'end' && (t.kind === 'tool' || t.text?.trim()))),
    });
    if (s.session_id) byClaudeId.set(`${s.host}:${s.session_id}`, s.key);
  }
  for (const live of lives) {
    noteModel(live.ranModel);
    const hookKey = live.claudeSessionId ? byClaudeId.get(`${live.host}:${live.claudeSessionId}`) : undefined;
    // A habit run shows under its Canopy, never as a chat row or in the counts, and neither does its hook row.
    if (live.canopy || (live as { unattended?: boolean }).unattended) { if (hookKey) rows.delete(hookKey); continue; }
    const hook = hookKey ? rows.get(hookKey) : undefined;
    const key = hook?.key ?? liveKey(live.id);
    rows.set(key, {
      key,
      title: plainChatTitle((live.renamed && live.title) || titles[key] || live.title || hook?.title || 'New session'),
      host: live.host,
      project: hook?.project ?? live.project ?? baseName(live.cwd),
      cwd: live.cwd,
      model: live.model ?? hook?.model ?? null,
      branch: hook?.branch ?? null,
      tool: hook?.tool ?? null,
      status: statuses.get(key)!,
      last: Math.max(Date.parse(live.updated), hook?.last ?? 0),
      since: hook?.since ?? Date.parse(live.updated),
      started: hook?.started ?? (Date.parse(live.created) || Date.parse(live.updated)),
      live,
      archived: live.archived,
      // Canopy started this chat, so it is never a background run; the server says the same once its state arrives.
      headless: false,
      root: live.root ?? hook?.root ?? null, why: hook?.why ?? null,
      account: live.account ?? hook?.account,
      // A Canopy engine row is listed as soon as it exists; an empty hook must not hide it mid-turn.
      empty: hook?.empty && !live ? true : false,
    });
  }
  // A chat whose stop event never arrived stays "working"; treat it as idle after 30 quiet minutes.
  const quiet = Date.now() - 30 * 60_000;
  for (const r of rows.values()) if (r.status === 'working' && r.last < quiet) r.status = 'idle';
  return [...rows.values()].sort((a, b) => b.last - a.last);
}

export function ago(last: number, now: number): string {
  const s = Math.max(0, now - last) / 1000;
  if (s < 60) return 'now';
  if (s < 3600) return `${Math.floor(s / 60)}m`;
  if (dayStart(last) === dayStart(now) || s < DAY / 1000) return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
  const yesterday = new Date(dayStart(now));
  yesterday.setDate(yesterday.getDate() - 1);
  if (dayStart(last) === yesterday.getTime()) return 'Yesterday';
  return new Date(last).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

/** "claude-opus-5-5[1m]" -> "Opus 5.5", "gpt-6.1-sol" -> "GPT-6.1 Sol"; unknown ids pass through. */
export function modelLabel(model: string | null): string {
  if (!model) return 'Claude';
  const known = modelInfo(model);
  if (known) return known.label;
  const m = model.replace(/^claude-/, '').replace(/\[.*\]$/, '');
  const hit = /^(opus|sonnet|haiku|fable)-(\d+)(?:-(\d+))?/i.exec(m);
  if (!hit) return m;
  return `${hit[1][0].toUpperCase()}${hit[1].slice(1).toLowerCase()} ${hit[2]}${hit[3] ? `.${hit[3]}` : ''}`;
}

export function ModelLogo({ model }: { model: string | null }) {
  return <BrandLogo kind={logoFor(model)} size={12} />;
}

export interface Project { id: string; name: string; host?: string; match?: string; sp?: ServerProject }
export const ARCHIVED_KEY = 'canopy.archived';
export const DELETED_KEY = 'canopy.deleted';
export const readJson = <T,>(key: string, fallback: T): T => {
  try { return (JSON.parse(localStorage.getItem(key) ?? 'null') as T) ?? fallback; } catch { return fallback; }
};
export const FILTER_KEY = 'canopy.filter';
export const CHAT_FILTER_KEY = 'canopy.chatFilter';
export { inClosestProject, inOwnProject, inProject, projectChoices, projectTip } from './projectMatch';


export const statusColor = (status: SessionStatus) => {
  if (status === 'working') return 'var(--working)';
  if (status === 'waiting') return 'var(--waiting)';
  if (status === 'stale') return 'var(--stale)';
  return 'var(--text-3)';
};

export function statusLabel(status: SessionStatus): string {
  if (status === 'working') return 'Working';
  if (status === 'waiting') return 'Waiting';
  if (status === 'stale') return 'Stale';
  return 'Idle';
}

const asked = new Map<string, boolean>();
/** True for a folder that is a registered Foreman workspace (Customers covers it), and for one not answered yet so it never flashes in the list. */
export function useWorkspaceFolders(folders: string[]): (folder: string | null) => boolean {
  const [, tick] = useState(0);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const key = folders.join('\n');
  useEffect(() => {
    for (const f of key ? key.split('\n') : []) {
      if (asked.has(f)) continue;
      asked.set(f, true);
      fetch(`api/projects/foreman-accounts?folder=${encodeURIComponent(f)}`).then((r) => (r.ok ? r.json() : null)).catch(() => null)
        .then((a: { workspace?: boolean } | null) => { asked.set(f, !!a?.workspace); if (mounted.current) tick((n) => n + 1); });
    }
  }, [key]);
  return (folder) => !!folder && asked.get(folder) !== false;
}

export function rowWorker(r: Row) {
  return {
    status: r.status,
    last_seen: new Date(r.last).toISOString(),
    updated: r.live?.updated,
    started: r.live?.updated,
  };
}

export function machineReachLabel(host: string, engines: { hosts?: Record<string, { ok: boolean }> } | null, rows: Row[]): string {
  const info = engines?.hosts?.[host];
  if (!info) return 'No data';
  if (!info.ok) return 'Offline';
  const onHost = rows.filter((r) => r.host === host);
  if (onHost.some((r) => isWorking(rowWorker(r)))) return 'Online';
  return 'Idle';
}

