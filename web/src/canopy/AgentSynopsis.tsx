import { useEffect, useState } from 'react';
import { listEvents } from '../api';
import { Markdown } from '../markdown';
import { collectChanges } from '../qol/fileChanges';
import { agentReport, synopsisFiles, type SynopsisFile } from './synopsisModel';

/** What a finished worker changed (diffs by file) and why (its final report). */
export function AgentSynopsis({ agentId, report }: { agentId: string; report?: string | null }) {
  const [state, setState] = useState<{ files: SynopsisFile[]; why: string | null } | null>(null);
  useEffect(() => {
    const ctl = new AbortController();
    listEvents({ since: '', offset: '0' }, { agent_id: agentId }, ctl.signal).then(({ events }) => {
      const own = events.filter((e) => e.agent_id === agentId);
      setState({ files: synopsisFiles(collectChanges(own)), why: agentReport(events, agentId, report ?? null) });
    }).catch(() => { if (!ctl.signal.aborted) setState({ files: [], why: report ?? null }); });
    return () => ctl.abort();
  }, [agentId, report]);
  if (!state) return null;
  return <div className="space-y-2 py-1.5 text-[13px] text-text-2">
    <div>
      <div className="mb-1 text-text-3">What changed</div>
      {state.files.length ? state.files.map((f) => <details key={f.path} open={!f.long} className="mb-1">
        <summary className="cursor-pointer break-all">{f.path} +{f.added} -{f.removed}</summary>
        <div className="max-h-80 overflow-auto"><Markdown text={f.markdown} /></div>
      </details>) : <div className="text-text-3">No file edits recorded for this worker.</div>}
    </div>
    <div>
      <div className="mb-1 text-text-3">Why</div>
      {state.why ? <div className="max-h-80 overflow-auto"><Markdown text={state.why} /></div> : <div className="text-text-3">No final report recorded.</div>}
    </div>
  </div>;
}
