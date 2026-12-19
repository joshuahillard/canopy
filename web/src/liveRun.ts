import type { DispatchRow, Row, ToolRow } from './chatRows';

export type Block = (Exclude<Row, ToolRow> & { retryText?: string }) | { kind: 'run'; key: string; rows: ToolRow[] };
export type LiveRun = { key: string; rows: ToolRow[]; numbers: number[] };

export function liftLiveRuns(blocks: Block[], working: Set<string>, busy: boolean): { flow: Block[]; live: LiveRun[] } {
  const lastOf = (kind: Block['kind']) => blocks.reduce((at, b, i) => b.kind === kind ? i : at, -1);
  const lastRun = lastOf('run');
  const lastMessage = lastOf('message');
  const lastMine = blocks.reduce((at, b, i) => b.kind === 'message' && b.mine ? i : at, -1);
  const live: LiveRun[] = [];
  const flow: Block[] = [];
  blocks.forEach((block, at) => {
    if (block.kind !== 'run' || at > lastMessage) return void flow.push(block);
    const rows: ToolRow[] = [];
    const kept: ToolRow[] = [];
    const numbers: number[] = [];
    block.rows.forEach((row, i) => {
      const isLive = row.kind === 'dispatch'
        ? !!row.agentId && working.has(row.agentId)
        : busy && at === lastRun && at > lastMine && row.steps.some(step => step.output === null);
      if (isLive) { rows.push(row); numbers.push(i); } else kept.push(row);
    });
    if (!rows.length) return void flow.push(block);
    live.push({ key: `live:${block.key}`, rows, numbers });
    if (kept.length) flow.push({ ...block, rows: kept });
  });
  return live.length ? { flow, live } : { flow: blocks, live };
}

// A rail moved under the latest reply stays working until its agent leaves workingWorkerIds, between tool calls too.
export const dispatchWorking = (row: DispatchRow, busy: boolean, live = false) => live || (busy && !row.result && row.steps.some(s => s.output === null));
