import { useState, type ReactNode } from 'react';
import { deleteRow, setRowArchived, useChatRows } from '../../archive';
import { ago, ModelLogo, type Row } from '../../sidebarRows';
import { patchProject, useProjects } from '../../projects/projects';
import { setMark, useChatMarks } from '../../qol/chatMarks';
import type { AppSettings } from '../../Settings';
import type { State } from '../../shared';
import { Hint, Switch } from '../ui';

const Card = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2" aria-label={title}>
    <h4 className="text-[length:var(--fs-title)] font-semibold text-text">{title}</h4>
    <div className="pv-card">{children}</div>
  </section>
);
const Empty = ({ children }: { children: ReactNode }) => <p className="pv-row text-[length:var(--fs-meta)] text-text-2">{children}</p>;
const danger = { color: 'var(--stale)' };

/** Settings > Archive, after MonoCode's: archived projects, archived chats with the sidebar switch, and starred chats. */
export function ArchivePage({ state, settings, onChange }: { state: State; settings: AppSettings; onChange: (p: Partial<AppSettings>) => void }) {
  const { projects } = useProjects();
  const archivedProjects = projects.filter((p) => p.archived);
  const { rows: all, refresh } = useChatRows(state);
  const marks = useChatMarks();
  const now = Date.now();
  const rows = all.filter((r) => r.archived);
  const starred = all.filter((r) => marks[r.key]?.starred);
  const [confirmKey, setConfirmKey] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const remove = (r: Row) => {
    setConfirmKey(null);
    setErrors((m) => ({ ...m, [r.key]: '' }));
    deleteRow(r).catch((e) => setErrors((m) => ({ ...m, [r.key]: e instanceof Error ? e.message : String(e) })));
  };
  return (
    <>
      <Hint>Projects and conversations you have archived.</Hint>
      <Card title="Archived projects">
        {archivedProjects.length === 0 ? <Empty>No archived projects.</Empty> : archivedProjects.map((p) => (
          <div key={p.id} className="pv-row">
            <div className="min-w-0">
              <div className="truncate text-[length:var(--fs-body)] text-text">{p.name}</div>
              {p.folder && <div className="pv-sub truncate" style={{ marginTop: 0 }}>{p.folder}</div>}
            </div>
            <div className="pv-controls"><button type="button" className="pv-ghost" onClick={() => void patchProject(p.id, { archived: false })}>Unarchive</button></div>
          </div>
        ))}
      </Card>
      <Card title="Archived chats">
        <div className="pv-row">
          <div className="min-w-0">
            <div className="text-[length:var(--fs-body)] text-text">Show archived in the sidebar</div>
            <p className="pv-sub" style={{ marginTop: 0 }}>Keep archived conversations listed alongside the active ones.</p>
          </div>
          <Switch on={!!settings.showArchivedInSidebar} label="Show archived in the sidebar" onChange={(showArchivedInSidebar) => onChange({ showArchivedInSidebar })} />
        </div>
        {rows.length === 0 ? <Empty>No archived chats.</Empty> : rows.map((r) => (
          <div key={r.key} className="pv-row">
            <div className="flex min-w-0 items-center gap-3">
              <ModelLogo model={r.model} />
              <div className="min-w-0">
                <div className="truncate text-[length:var(--fs-body)] text-text">{r.title}</div>
                {errors[r.key] && <p role="alert" className="text-[length:var(--fs-meta)]" style={danger}>Could not delete: {errors[r.key]}</p>}
              </div>
            </div>
            <div className="pv-controls">
              <span className="text-[length:var(--fs-meta)] tabular-nums text-text-2">{ago(r.last, now)}</span>
              {confirmKey === r.key ? (
                <>
                  <span role="alert" className="text-[length:var(--fs-meta)] text-text">Delete forever? This cannot be undone.</span>
                  <button type="button" className="pv-ghost" autoFocus onClick={() => setConfirmKey(null)}>Cancel</button>
                  <button type="button" className="pv-ghost" style={danger} onClick={() => remove(r)}>Delete forever</button>
                </>
              ) : (
                <>
                  <button type="button" className="pv-ghost" onClick={() => setRowArchived(r, false, refresh)}>Unarchive</button>
                  <button type="button" className="pv-ghost" style={danger} onClick={() => setConfirmKey(r.key)}>Delete</button>
                </>
              )}
            </div>
          </div>
        ))}
      </Card>
      <Card title="Starred chats">
        {starred.length === 0 ? <Empty>No starred chats. Star one from its menu.</Empty> : starred.map((r) => (
          <div key={r.key} className="pv-row">
            <div className="flex min-w-0 items-center gap-3">
              <ModelLogo model={r.model} />
              <span className="min-w-0 truncate text-[length:var(--fs-body)] text-text">{r.title}</span>
            </div>
            <div className="pv-controls"><button type="button" className="pv-ghost" onClick={() => setMark(r.key, { starred: false })}>Unstar</button></div>
          </div>
        ))}
      </Card>
    </>
  );
}
