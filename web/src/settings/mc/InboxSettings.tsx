import { useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import { Check } from 'lucide-react';
import { BrandLogo } from '../../logos';
import { fetchInboxItems, linearTeams, loadConnectors, useConnectors } from '../../connectors/api';
import type { LinearTeam } from '../../connectors/inboxModel';
import { setHiddenLinear, useInboxSeen } from '../../connectors/inboxSeen';
import { CliConnector, Row as ConnectorRow } from '../../connectors/ConnectorsPanel';

const Group = ({ provider, title, description, children }: { provider: 'github' | 'linear'; title: string; description: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2" aria-label={title}>
    <div>
      <h4 className="flex items-center gap-2 text-[length:var(--fs-title)] font-semibold text-text"><BrandLogo kind={provider} size={16} />{title}</h4>
      <p className="pv-sub" style={{ marginTop: 0 }}>{description}</p>
    </div>
    <div className="pv-card">{children}</div>
  </section>
);

/** One checkbox row: checked means the team or project shows in the Inbox. */
function PickRow({ label, hint, checked, onToggle }: { label: string; hint?: string; checked: boolean; onToggle: () => void }) {
  return (
    <button type="button" role="checkbox" aria-checked={checked} onClick={onToggle} className="pv-row w-full text-left hover:bg-hover">
      <span className="min-w-0 truncate text-[length:var(--fs-body)] text-text">{label}{hint && <span className="ml-2 text-text-2">{hint}</span>}</span>
      <span className="grid size-4 shrink-0 place-items-center">{checked && <Check size={14} aria-hidden />}</span>
    </button>
  );
}

/** Teams and projects Josh can hide from the Inbox, kept in the inbox seen state on the server. */
function LinearFilters() {
  const seen = useInboxSeen();
  const [teams, setTeams] = useState<LinearTeam[]>([]);
  const [projects, setProjects] = useState<{ id: string; name: string }[]>([]);
  useEffect(() => {
    let live = true;
    void linearTeams().then((t) => live && setTeams(t), () => undefined);
    void fetchInboxItems('linear', { state: 'all' }).then((items) => {
      const byId = new Map<string, string>();
      for (const i of items) if (i.projectId?.trim() && i.projectName) byId.set(i.projectId.trim(), i.projectName);
      if (live) setProjects([...byId].map(([id, name]) => ({ id, name })).sort((a, b) => a.name.localeCompare(b.name)));
    }, () => undefined);
    return () => { live = false; };
  }, []);
  const hiddenTeams = useMemo(() => new Set(seen?.hiddenLinearTeams), [seen]);
  const hiddenProjects = useMemo(() => new Set(seen?.hiddenLinearProjects), [seen]);
  const flip = (set: Set<string>, id: string) => { const next = new Set(set); if (!next.delete(id)) next.add(id); return [...next]; };
  return (
    <>
      {teams.length > 0 && <>
        <p className="pv-row pv-sub">Unchecked teams stay out of the inbox.</p>
        {teams.map((t) => <PickRow key={t.id} label={t.name} hint={t.key} checked={!hiddenTeams.has(t.id)} onToggle={() => void setHiddenLinear({ teams: flip(hiddenTeams, t.id) })} />)}
      </>}
      {projects.length > 0 && <>
        <p className="pv-row pv-sub">Unchecked projects stay out of the inbox.</p>
        {projects.map((p) => <PickRow key={p.id} label={p.name} checked={!hiddenProjects.has(p.id)} onToggle={() => void setHiddenLinear({ projects: flip(hiddenProjects, p.id) })} />)}
      </>}
    </>
  );
}

/** Settings > Inbox: sign in to GitHub and Linear, and pick what shows in the Inbox. */
export function InboxSettings() {
  const { list, error } = useConnectors();
  const github = list?.find((c) => c.id === 'github');
  const linear = list?.find((c) => c.id === 'linear');
  const reload = () => loadConnectors(true);
  return (
    <>
      {error && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{error}</p>}
      <Group provider="github" title="GitHub" description="Pull requests, reviews, and issues, read through the GitHub CLI.">
        {github ? <CliConnector c={github} onChange={reload} /> : <p className="pv-row pv-sub">{list ? 'GitHub is not available on this server.' : 'Loading'}</p>}
      </Group>
      <Group provider="linear" title="Linear" description="Issues assigned to you, from the teams you pick.">
        {linear ? <ConnectorRow c={linear} onChange={reload} /> : <p className="pv-row pv-sub">{list ? 'Linear is not available on this server.' : 'Loading'}</p>}
        {linear?.status.signedIn && <LinearFilters />}
      </Group>
    </>
  );
}
