import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { ConnectorIcon } from '../connectors/ConnectorIcon';
import { fetchInboxItems, inboxConnectors, linearTeams, loadConnectors, useConnectors } from '../connectors/api';
import type { LinearTeam } from '../connectors/inboxModel';
import { setHiddenLinear, useInboxSeen } from '../connectors/inboxSeen';
import { CliConnector, Row } from '../connectors/ConnectorsPanel';

function Source({ kind, title, hint, children }: { kind: string; title: string; hint: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <div>
        <h4 className="flex items-center gap-2 text-[length:var(--fs-body)] font-semibold text-text"><ConnectorIcon id={kind} icon="" size={16} />{title}</h4>
        <p className="pv-sub">{hint}</p>
      </div>
      <div className="pv-card cg-glass">{children}</div>
    </section>
  );
}

const Missing = ({ loading, what }: { loading: boolean; what: string }) => (
  <div className="pv-row"><p className="pv-sub" style={{ marginTop: 0 }}>{loading ? 'Loading…' : `${what} is not available on this server.`}</p></div>
);

function PickRow({ label, hint, on, onToggle }: { label: string; hint?: string; on: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={on} className="pv-row w-full text-left hover:bg-hover" onClick={onToggle}>
      <span className="min-w-0 truncate text-[length:var(--fs-body)] text-text">{label}{hint && <span className="ml-2 text-text-3">{hint}</span>}</span>
      <span aria-hidden className="grid size-4 shrink-0 place-items-center rounded-[var(--radius-s)] border border-[var(--border-strong)]">{on && <Check size={14} />}</span>
    </button>
  );
}

function LinearFilters() {
  const seen = useInboxSeen();
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    linearTeams().then((t) => { if (live) setTeams(t); }, () => undefined);
    fetchInboxItems('linear', { state: 'all' }).then((items) => {
      const byId = new Map<string, string>();
      for (const i of items) {
        const id = i.projectId?.trim();
        if (id) byId.set(id, i.projectName ?? id);
      }
      if (live) setProjects([...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
    }, () => undefined);
    return () => { live = false; };
  }, []);
  const flip = (list: string[], id: string) => (list.includes(id) ? list.filter((x) => x !== id) : [...list, id]);
  const hiddenTeams = seen?.hiddenLinearTeams ?? [];
  const hiddenProjects = seen?.hiddenLinearProjects ?? [];
  return (
    <>
      {teams.length > 0 && <>
        <div className="pv-row"><p className="pv-sub" style={{ marginTop: 0 }}>Teams you uncheck stay out of the inbox.</p></div>
        {teams.map((t) => <PickRow key={t.id} label={t.name} hint={t.key} on={!hiddenTeams.includes(t.id)} onToggle={() => void setHiddenLinear({ teams: flip(hiddenTeams, t.id) })} />)}
      </>}
      {projects.length > 0 && <>
        <div className="pv-row"><p className="pv-sub" style={{ marginTop: 0 }}>Projects you uncheck are hidden from the Linear list.</p></div>
        {projects.map((p) => <PickRow key={p.id} label={p.name} on={!hiddenProjects.includes(p.id)} onToggle={() => void setHiddenLinear({ projects: flip(hiddenProjects, p.id) })} />)}
      </>}
    </>
  );
}

export function InboxSettings() {
  const { list, error } = useConnectors();
  const reload = () => loadConnectors(true);
  const github = list?.find((c) => c.id === 'github');
  const linear = list?.find((c) => c.id === 'linear');
  return (
    <div className="flex flex-col gap-5">
      {error && <p role="alert" className="pv-sub" style={{ color: 'var(--stale)' }}>{error}</p>}
      <Source kind="github" title="GitHub" hint="Pull requests, reviews and issues come in through the GitHub CLI.">
        {github ? <CliConnector c={github} onChange={reload} /> : <Missing loading={!list} what="GitHub" />}
      </Source>
      <Source kind="linear" title="Linear" hint="Issues assigned to you, from the teams you choose.">
        {linear ? <Row c={linear} onChange={reload} /> : <Missing loading={!list} what="Linear" />}
        {linear?.status.signedIn && <LinearFilters />}
      </Source>
      {inboxConnectors(list).map((c) => (
        <Source key={c.id} kind={c.id} title={c.name} hint="Items come into the Inbox once you sign in.">
          <Row c={c} onChange={reload} />
        </Source>
      ))}
    </div>
  );
}
