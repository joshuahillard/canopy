import { useState } from 'react';
import type { ReactNode } from 'react';
import { useProjects, patchProject } from '../projects/projects';
import { deleteRow, setRowArchived, useChatRows } from '../archive';
import { useChatMarks, setMark } from '../qol/chatMarks';
import { ModelLogo, ago } from '../sidebarRows';
import type { State } from '../shared';
import type { AppSettings } from '../Settings';
import { Button } from '../ui';
import { Hint, Switch } from './ui';

const Empty = ({ children }: { children: ReactNode }) => <div className="pv-row text-[length:var(--fs-meta)] text-text-2">{children}</div>;

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section aria-label={title} className="flex flex-col gap-2">
      <h4 className="text-[length:var(--fs-body)] font-semibold text-text">{title}</h4>
      <div className="pv-card">{children}</div>
    </section>
  );
}

const Ghost = ({ danger, ...rest }: { danger?: boolean } & React.ButtonHTMLAttributes<HTMLButtonElement>) => (
  <Button variant={danger ? 'ghost' : 'default'} className={danger ? 'st-danger' : ''} {...rest} />
);

export function ArchivePage({ state, settings, onChange }: { state: State; settings: AppSettings; onChange: (p: Partial<AppSettings>) => void }) {
  const { projects } = useProjects();
  const { rows, refresh } = useChatRows(state);
  const marks = useChatMarks();
  const [armed, setArmed] = useState<string | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const now = Date.now();
  const archivedProjects = projects.filter((p) => p.archived);
  const archivedChats = rows.filter((r) => r.archived);
  const starred = rows.filter((r) => marks[r.key]?.starred);

  const destroy = (row: (typeof rows)[number]) => {
    setArmed(null);
    setErrors((e) => ({ ...e, [row.key]: '' }));
    deleteRow(row).catch((e: unknown) => setErrors((m) => ({ ...m, [row.key]: e instanceof Error ? e.message : 'Could not delete this chat.' })));
  };

  return (
    <div className="flex flex-col gap-5">
      <Hint>Projects and chats you archived live here. Restore them, delete them for good, or find the ones you starred.</Hint>
      <Card title="Archived projects">
        {archivedProjects.length === 0 && <Empty>No archived projects.</Empty>}
        {archivedProjects.map((p) => (
          <div key={p.id} className="pv-row">
            <div className="min-w-0">
              <div className="truncate text-[length:var(--fs-body)] text-text">{p.name}</div>
              {p.folder && <div className="truncate text-[length:var(--fs-meta)] text-text-2">{p.folder}</div>}
            </div>
            <Ghost onClick={() => void patchProject(p.id, { archived: false })}>Unarchive</Ghost>
          </div>
        ))}
      </Card>
      <Card title="Archived chats">
        <div className="pv-row">
          <div className="min-w-0">
            <div className="text-[length:var(--fs-body)] text-text">List archived items in the sidebar</div>
            <Hint>Archived chats stay in the sidebar list next to active ones.</Hint>
          </div>
          <Switch on={!!settings.showArchivedInSidebar} label="List archived items in the sidebar" onChange={(v) => onChange({ showArchivedInSidebar: v })} />
        </div>
        {archivedChats.length === 0 && <Empty>No archived chats.</Empty>}
        {archivedChats.map((r) => (
          <div key={r.key} className="pv-row">
            <div className="flex min-w-0 items-center gap-2">
              <ModelLogo model={r.model} />
              <div className="min-w-0">
                <div className="truncate text-[length:var(--fs-body)] text-text">{r.title}</div>
                {errors[r.key] && <p role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>{errors[r.key]}</p>}
              </div>
            </div>
            <div className="pv-controls">
              <span className="text-[length:var(--fs-meta)] text-text-3">{ago(r.last, now)}</span>
              {armed === r.key ? <>
                <span role="alert" className="text-[length:var(--fs-meta)]" style={{ color: 'var(--stale)' }}>This deletes the chat for good. You cannot undo it.</span>
                <Ghost autoFocus onClick={() => setArmed(null)}>Cancel</Ghost>
                <Ghost danger onClick={() => destroy(r)}>Delete forever</Ghost>
              </> : <>
                <Ghost onClick={() => setRowArchived(r, false, refresh)}>Unarchive</Ghost>
                <Ghost danger onClick={() => setArmed(r.key)}>Delete</Ghost>
              </>}
            </div>
          </div>
        ))}
      </Card>
      <Card title="Starred chats">
        {starred.length === 0 && <Empty>No starred chats. Star one from the chat menu.</Empty>}
        {starred.map((r) => (
          <div key={r.key} className="pv-row">
            <div className="flex min-w-0 items-center gap-2"><ModelLogo model={r.model} /><span className="truncate text-[length:var(--fs-body)] text-text">{r.title}</span></div>
            <Ghost onClick={() => setMark(r.key, { starred: false })}>Unstar</Ghost>
          </div>
        ))}
      </Card>
    </div>
  );
}
