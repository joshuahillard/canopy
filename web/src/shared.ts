// @ts-expect-error the .mjs reducer has no declaration file; its types live in shared/types.d.ts
import * as impl from '../../shared/reduce.mjs';
import type { HookEvent, State } from '../../shared/types';

export type { CurrentTool, HookEvent, Session, State, Subagent, Trail } from '../../shared/types';
export const emptyState = impl.emptyState as () => State;
export const reduce = impl.reduce as (state: State, event: HookEvent) => State;
export const reduceAll = impl.reduceAll as (state: State, events: Iterable<HookEvent>) => State;
export const markStale = impl.markStale as (state: State, nowIso: string) => State;
