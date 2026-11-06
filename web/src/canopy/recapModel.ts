import { collectChanges, normPath, type FileChange } from '../qol/fileChanges.ts';
import { synopsisFiles, type SynopsisFile } from './synopsisModel.ts';
import { buildTree, type BranchStatus } from './treeModel.ts';
import { lastActivity, QUIET_AFTER_MS } from './live.ts';
import type { Session } from '../shared';

export interface RecapDoc { path: string; name: string; vault: boolean; created: boolean; added: number; removed: number; preview: string | null }
export interface RecapRepo { repo: string; files: (SynopsisFile & { created: boolean })[] }
export interface RecapAgent { id: string; name: string; type: string; status: BranchStatus; model: string | null; reason: string | null }
export interface Recap {
  title: string | null;
  docs: RecapDoc[];
  repos: RecapRepo[];
  agents: RecapAgent[];
  open: string[];
  fileCount: number;
}

const DOC_EXT = /\.(md|mdx|txt|docx)$/i;
const PREVIEW_MAX = 6000;
const base = (p: string) => p.slice(p.lastIndexOf('/') + 1);

export const isVaultPath = (p: string) => /Library Nook/i.test(p) || /\/Documents\/[^/]*vault[^/]*\//i.test(normPath(p));

/** Repo for a path: the folder under .../Personal/, else the chat's working folder name, else "Other". */
export function repoOf(path: string, cwd: string | null): string {
  const p = normPath(path);
  const m = /\/Personal\/([^/]+)\//i.exec(p);
  if (m) return m[1];
  const c = cwd ? normPath(cwd).replace(/\/+$/, '') : '';
  if (c && p.toLowerCase().startsWith(c.toLowerCase() + '/')) return base(c);
  return 'Other';
}

function previewOf(change: FileChange): string | null {
  if (!change.created || !/\.(md|mdx)$/i.test(change.path)) return null;
  const write = [...change.edits].reverse().find((e) => e.tool === 'Write' && !e.failed && e.known && e.new);
  if (!write) return null;
  return write.new.length > PREVIEW_MAX ? write.new.slice(0, PREVIEW_MAX) + '\n\n…' : write.new;
}

type Ev = Parameters<typeof collectChanges>[0][number];

const quietAt = (w: Parameters<typeof lastActivity>[0], now: number) => now - lastActivity(w) >= QUIET_AFTER_MS;

/**
 * Changes only when this chat or one of its workers does something, or goes quiet. The state stream hands every chat a
 * new session object on any event from any chat, so the recap is keyed on this instead of the object.
 */
export const recapMark = (s: Session, now = Date.now()) =>
  [s.key, s.last_seen, s.cwd, quietAt(s, now), ...Object.values(s.subagents).map((w) => `${w.agent_id}:${w.status}:${w.last_seen ?? ''}:${w.ended ?? ''}:${quietAt(w, now)}`)].join('|');

export function buildRecap(session: Session, events: Ev[], now = Date.now()): Recap {
  const all = collectChanges(events);
  const changes = all.filter((c) => c.edits.some((e) => !e.failed));
  const files = new Map(synopsisFiles(changes).map((f) => [f.path, f]));
  const docs: RecapDoc[] = [];
  const byRepo = new Map<string, RecapRepo>();
  for (const c of changes) {
    if (DOC_EXT.test(c.path)) {
      docs.push({ path: c.path, name: base(c.path), vault: isVaultPath(c.path), created: c.created, added: c.added, removed: c.removed, preview: previewOf(c) });
      continue;
    }
    const f = files.get(c.path);
    if (!f) continue;
    const repo = repoOf(c.path, session.cwd);
    const group = byRepo.get(repo) ?? { repo, files: [] };
    group.files.push({ ...f, created: c.created });
    byRepo.set(repo, group);
  }
  const { branches } = buildTree(session, { now });
  const agents: RecapAgent[] = branches.map((b) => ({ id: b.id, name: b.name, type: b.agentType, status: b.status, model: b.modelLabel === 'Model unknown' ? null : b.modelLabel, reason: b.reason }));
  const open: string[] = [];
  for (const a of agents) {
    if (a.status === 'running') open.push(`${a.name} is still running`);
    else if (a.status === 'waiting') open.push(`${a.name} is waiting on you`);
    else if (a.status === 'quiet') open.push(`${a.name} has gone quiet and has not finished`);
    else if (a.status === 'failed') open.push(`${a.name} failed`);
  }
  for (const c of all) {
    const failed = c.edits.filter((e) => e.failed).length;
    if (failed) open.push(`${failed} failed ${failed === 1 ? 'edit' : 'edits'} to ${base(c.path)}`);
  }
  return {
    title: session.ask || null,
    docs,
    repos: [...byRepo.values()],
    agents,
    open,
    fileCount: docs.length + [...byRepo.values()].reduce((n, r) => n + r.files.length, 0),
  };
}
