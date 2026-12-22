import { useState, type CSSProperties } from 'react';
import { Button } from '../ui';
import { ago } from '../sidebarRows';
import { Spark } from './CloudCharts';
import {
  crewCards, fleetFilter, fleetSort, fmtTime, fmtWhen, kpis, latestRun, needsByCrew, obsidianUrl, outputsTree, problemsNewestFirst, retryAgents, todayFiles, todayTicks,
} from './model';
import type { CloudAgent, CloudFleet, CloudStatus } from './types';

const crewVar = (c: string): CSSProperties => ({ ['--crew' as string]: c });
const openReport = (vault: string | null, rel: string | null) => { const u = obsidianUrl(vault, rel); if (u) window.open(u, '_blank', 'noopener'); };
const STATUS_LABEL: Record<CloudStatus, string> = { wait: 'Needs you', busy: 'Running', ok: 'Reported', soon: 'Not started', stale: 'Stale' };
const Pill = ({ k, label }: { k: string; label: string }) => <span className={`cl-pill ${k}`}><i className={`cl-dot ${k}`} />{label}</span>;

export function Kpis({ fleet, now }: { fleet: CloudFleet; now: number }) {
  return (
    <div className="cl-kpis">
      {kpis(fleet, now).map((k) => (
        <section key={k.label} className="cl-card cg-glass cl-kpi">
          <div className="cl-k-l">{k.label}</div>
          <div className="cl-k-r"><span className="cl-k-n" style={{ color: k.color }}>{k.value}</span><Spark vals={k.spark} color={k.color} /></div>
          <div className="cl-k-s">{k.meta}</div>
        </section>
      ))}
    </div>
  );
}

export function Mid({ fleet, now }: { fleet: CloudFleet; now: number }) {
  const run = latestRun(fleet.runs);
  const agent = run ? fleet.agents.find((a) => a.id === run.agent) : undefined;
  const crew = agent ? fleet.crews.find((c) => c.id === agent.crew) : undefined;
  const ticks = todayTicks(fleet, now);
  const groups = needsByCrew(fleet);
  const files = run?.files ?? [];
  return (
    <div className="cl-mid">
      <section className="cl-card cg-glass cl-run" style={crewVar(crew?.color ?? 'var(--accent-text)')}>
        <div className="cl-c-h">
          <div>
            <div className="cl-t">Latest run</div>
            <div className="cl-s">{run ? `${agent?.name ?? run.agent} · ${crew?.name ?? ''} · ${fmtWhen(run.at, now)}${run.retry ? ' · retry' : ''}` : 'No runs in the last 14 days'}</div>
          </div>
          {run && <Button onClick={() => openReport(fleet.vault, agent?.report ?? null)} disabled={!obsidianUrl(fleet.vault, agent?.report ?? null)}>Report</Button>}
        </div>
        {run && <p className="cl-subject">{run.subject}</p>}
        <div className="cl-canvas">
          {files.slice(0, 5).map((f, i) => (
            <button key={f} type="button" className="cl-step" title={f} disabled={!obsidianUrl(fleet.vault, f)} onClick={() => openReport(fleet.vault, f)}>
              <span className="cl-s-h"><span className="cl-s-n">{i + 1}</span><span className="cl-s-t">{f.split('/').pop()}</span></span>
              <span className="cl-s-m">written</span>
            </button>
          ))}
          {files.length > 5 && <div className="cl-step cl-more"><span className="cl-s-t">+{files.length - 5} more</span></div>}
          {!files.length && <div className="cl-step cl-more"><span className="cl-s-m">This run wrote no files</span></div>}
        </div>
        {agent?.summary && <div className="cl-sum"><div className="cl-s">What it reported</div><p className="cl-body">{agent.summary}</p></div>}
        <div className="cl-tl-wrap">
          <div className="cl-t">Runs today</div>
          <div className="cl-s">{ticks.length} {ticks.length === 1 ? 'run' : 'runs'} · one mark per run · colored by crew</div>
          <div className="cl-tl">
            {ticks.map((t, i) => <i key={i} className="cl-tk" title={`${t.agent} ${fmtTime(t.at)}`} style={{ left: `${t.pct}%`, ...crewVar(fleet.crews.find((c) => c.id === t.crew)?.color ?? 'var(--text-3)') }} />)}
          </div>
          <div className="cl-tl-l">{['6 am', '9 am', 'noon', '3 pm', '6 pm', '9 pm'].map((h) => <span key={h}>{h}</span>)}</div>
        </div>
      </section>
      <section className="cl-card cg-glass cl-queue">
        <div className="cl-c-h">
          <div>
            <div className="cl-t">Approval queue</div>
            <div className="cl-s">Writes paused for your call · {fleet.needs.length} {fleet.needs.length === 1 ? 'item' : 'items'} in {groups.length} {groups.length === 1 ? 'crew' : 'crews'}</div>
          </div>
          {fleet.needs.length > 0 && <Pill k="wait" label={`${fleet.needs.length} pending`} />}
        </div>
        {!groups.length && <p className="cl-s">Nothing waits on you.</p>}
        {groups.map((g) => (
          <div className="cl-q" key={g.crew.id} style={crewVar(g.crew.color)}>
            <div className="cl-q-h">
              <span className="cl-q-t">{g.crew.name}</span><span className="cl-q-c">{g.needs.length}</span>
              <span className={`cl-sev ${g.severity}`}>{g.severity}</span>
            </div>
            {g.needs.map((n) => (
              <div className="cl-q-i" key={n.id} title={n.title}>
                <span>{n.title}</span>
                <Button disabled={!obsidianUrl(fleet.vault, n.report)} onClick={() => openReport(fleet.vault, n.report)}>Review</Button>
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}

export function Crews({ fleet, now }: { fleet: CloudFleet; now: number }) {
  return (
    <div className="cl-crews">
      {crewCards(fleet, now).map((c) => (
        <section key={c.crew.id} className="cl-card cg-glass cl-crew" style={crewVar(c.crew.color)}>
          <div className="cl-cw-h"><span className="cl-cw-n">{c.crew.name}</span><Pill k={c.health.key} label={c.health.label} /></div>
          <div className="cl-cw-l">{c.line}</div>
          <div className="cl-cw-m">{c.agents.length} agents · {c.ranToday} ran today</div>
          <div className="cl-cw-m">{c.next ? `next ${fmtWhen(c.next, now)}` : 'nothing scheduled'}</div>
        </section>
      ))}
    </div>
  );
}

export function Fleet({ fleet, now, q }: { fleet: CloudFleet; now: number; q: string }) {
  const [all, setAll] = useState(false);
  const rows = fleetSort(fleetFilter(fleet.agents, fleet.crews, q));
  const shown = all || q ? rows : rows.slice(0, 5);
  const crew = (a: CloudAgent) => fleet.crews.find((c) => c.id === a.crew);
  return (
    <section className="cl-card cg-glass cl-fleet">
      <div className="cl-c-h">
        <div><div className="cl-t">Agent fleet</div><div className="cl-s">{rows.length} agents · needs you and running first</div></div>
        {!q && rows.length > 5 && <Button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</Button>}
      </div>
      <div className="cl-tscroll">
        <table>
          <thead><tr><th>Agent</th><th>Crew</th><th>Status</th><th className="num">Runs 7d</th><th>7 days</th><th>Of expected</th><th>Last</th><th>Next</th><th /></tr></thead>
          <tbody>
            {shown.map((a) => {
              const c = crew(a);
              return (
                <tr key={a.id} className={a.status} style={crewVar(c?.color ?? 'var(--text-3)')}>
                  <td><i className="cl-sw" />{a.name}</td>
                  <td><span className="cl-cw">{c?.name}</span></td>
                  <td><Pill k={a.status} label={STATUS_LABEL[a.status]} /></td>
                  <td className="num">{a.runs7}</td>
                  <td><Spark vals={a.days} color="var(--crew)" w={64} h={20} cls="cl-spark cl-spark-sm" /></td>
                  <td><span className="cl-bar" title={`${a.runs7} of ${a.expected7}`}><i style={{ width: `${Math.min(100, a.expected7 ? (a.runs7 / a.expected7) * 100 : 0)}%` }} /></span></td>
                  <td>{a.lastAt ? fmtWhen(a.lastAt, now) : 'not run'}</td>
                  <td>{a.nextAt ? fmtWhen(a.nextAt, now) : 'none'}</td>
                  <td className="act"><Button disabled={!obsidianUrl(fleet.vault, a.report)} onClick={() => openReport(fleet.vault, a.report)}>Report</Button></td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!rows.length && <p className="cl-s">No agent matches.</p>}
      </div>
    </section>
  );
}

export function Bottom({ fleet, now }: { fleet: CloudFleet; now: number }) {
  const name = (id: string) => fleet.agents.find((a) => a.id === id)?.name ?? id;
  const [all, setAll] = useState(false);
  const probs = problemsNewestFirst(fleet.problems);
  const retries = retryAgents(fleet.agents);
  const files = todayFiles(fleet, now);
  const tree = outputsTree(files);
  return (
    <div className="cl-bottom">
      <section className="cl-card cg-glass">
        <div className="cl-c-h">
          <div><div className="cl-t">Problems and retries</div><div className="cl-s">{probs.length} {probs.length === 1 ? 'problem' : 'problems'} · {retries.reduce((n, a) => n + a.retries, 0)} retries in 7 days</div></div>
          {probs.length > 8 && <Button onClick={() => setAll(!all)}>{all ? 'Show fewer' : `Show all ${probs.length}`}</Button>}
        </div>
        {(fleet.handled ?? []).map((h) => (
          <div className="cl-prob" key={h.key} data-handled={h.state}>
            <span className="cl-prob-a">{h.label}</span><span className="cl-prob-t">{ago(h.at, now)}</span>
            <span className={`cl-kind ${h.state}`}>{h.state === 'fixed' ? 'Fixed' : h.state === 'trying' ? 'Retrying' : 'Needs you'}</span><span className="cl-prob-l" title={h.line}>{h.line}</span>
          </div>
        ))}
        {!probs.length && !fleet.handled?.length && <p className="cl-s">No problems logged.</p>}
        {(all ? probs : probs.slice(0, 8)).map((p, i) => (
          <div className="cl-prob" key={i}>
            <span className="cl-prob-a">{name(p.agent)}</span><span className="cl-prob-t">{ago(p.at, now)}</span>
            <span className={`cl-kind ${p.kind}`}>{p.kind}</span><span className="cl-prob-l" title={p.line}>{p.line}</span>
          </div>
        ))}
        {retries.length > 0 && <div className="cl-retries">{retries.map((a) => <span key={a.id} className="cl-chip">{a.name} · {a.retries} {a.retries === 1 ? 'retry' : 'retries'}</span>)}</div>}
      </section>
      <section className="cl-card cg-glass">
        <div className="cl-c-h"><div><div className="cl-t">Written to the vault today</div><div className="cl-s">{files.length} {files.length === 1 ? 'file' : 'files'} · {fleet.outputs.length} outside 20 Outputs/Cloud</div></div></div>
        {!tree.length && <p className="cl-s">Nothing written yet today.</p>}
        {tree.map((t) => (
          <div className="cl-tree" key={t.folder}>
            <div className="cl-tree-f">{t.folder} <span>{t.files.length}</span></div>
            {t.files.map((f) => (
              <div className="cl-tree-r" key={f.path}>
                <button type="button" className="cl-link" disabled={!obsidianUrl(fleet.vault, f.path)} onClick={() => openReport(fleet.vault, f.path)} title={f.path}>{f.name}</button>
                <span className="cl-tree-a">{name(f.agent)} · {fmtTime(f.at)}</span>
              </div>
            ))}
          </div>
        ))}
      </section>
    </div>
  );
}
