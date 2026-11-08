import { useCallback, useEffect, useState } from 'react';
import { call } from '../settings/ui';
import { forestReply } from './view';

export type Role = 'owner' | 'admin' | 'member' | 'viewer';
export type PlanStatus = 'idea' | 'planned' | 'doing' | 'blocked' | 'done';
export const STATUSES: PlanStatus[] = ['idea', 'planned', 'doing', 'blocked', 'done'];
export const STATUS_LABEL: Record<PlanStatus, string> = { idea: 'Idea', planned: 'Planned', doing: 'Doing', blocked: 'Blocked', done: 'Done' };

export interface Member { id: string; name: string; role: Role; joinedAt: string; lastSeen: string }
export interface Plan { id: string; title: string; body: string; status: PlanStatus; ownerId: string; createdAt: string; updatedAt: string }
export interface Comment { id: string; planId: string; authorId: string; text: string; ts: string }
export interface Activity { sessionId?: string; project?: string; title?: string; status?: string; tool?: string; agent?: string; updatedAt?: string }
export interface HostState { org: { name: string; instructions: string } | null; me: Member | null; members: Member[]; plans: Plan[]; comments: Comment[]; activity: Record<string, Activity[]> }
export interface Invite { id: string; role: Role; expiresAt: string; usesLeft: number }
export type ForestView = { linked: false } | { linked: true; hostUrl: string; memberId: string; orgName: string; shareProjects: string[]; state: HostState | null };

export const canManage = (me: Member | null | undefined) => me?.role === 'owner' || me?.role === 'admin';
export const canWrite = (me: Member | null | undefined) => !!me && me.role !== 'viewer';

export { personColor } from './view';

/** Forest link and host state. Polls every 3 s, as docs/forest.md says for v1. */
export function useForest() {
  const [view, setView] = useState<ForestView | null>(null);
  const [error, setError] = useState<string | null>(null);
  const reload = useCallback(async () => {
    const r = await call<ForestView>('api/forest');
    const n = forestReply(r);
    if (n.view) { setView(n.view); setError(null); } else setError(n.error);
  }, []);
  useEffect(() => {
    void reload();
    const t = setInterval(() => { if (!document.hidden) void reload(); }, 3000);
    return () => clearInterval(t);
  }, [reload]);
  /** Runs a write, then reloads. Returns the error text, or null. */
  const act = useCallback(async (url: string, method: string, body?: unknown) => {
    const r = await call(url, method, body);
    await reload();
    return r.ok ? null : (r.error ?? 'Request failed.');
  }, [reload]);
  return { view, error, reload, act };
}
