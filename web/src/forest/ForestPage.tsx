import { useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from 'react';
import { MessageSquare, Plus, Settings2, Trash2 } from 'lucide-react';
import { Button, GlassOverlay, IconButton, PageHeader, Segmented } from '../ui';
import { call } from '../settings/ui';
import { CanopyMark } from '../CanopyMark';
import { useProjects } from '../projects/projects';
import { canManage, canWrite, personColor, STATUS_LABEL, STATUSES, useForest, type Activity, type HostState, type Invite, type Member, type Plan, type PlanStatus, type Role } from './api';

type Act = (url: string, method: string, body?: unknown) => Promise<string | null>;

/** A person's own Canopy mark: the plant drawn in their color. */
function Mark({ color, size = 28 }: { color: string; size?: number }) {
  return <span className="fr-mark" style={{ '--accent-fill': `color-mix(in srgb, ${color} 70%, black)`, '--accent-text': color, '--done': `color-mix(in srgb, ${color} 45%, white)` } as CSSProperties}><CanopyMark size={size} /></span>;
}

const dotOf = (status?: string) => (status === 'working' ? 'is-busy' : status === 'waiting' ? 'is-wait' : '');
const running = (a: Activity[]) => a.filter((x) => x.status === 'working' || x.status === 'waiting');
const FrPage = ({ children }: { children: ReactNode }) => (
  <div className="fr-page relative isolate !p-[var(--space-6)]">
    <div className="dg-field-pin !absolute !-z-10 inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
    {children}
  </div>
);

export function ForestPage() {
  const { view, error, act } = useForest();
  if (!view) return <FrPage><p className="fr-quiet" role="status">{error ?? 'Loading Forest…'}</p></FrPage>;
  if (!view.linked) return <JoinForest act={act} />;
  const s = view.state;
  if (!s) return <FrPage><PageHeader title={view.orgName || 'Forest'} subtitle="Waiting for the Forest host. Canopy keeps trying." /></FrPage>;
  return <Forest s={s} shareProjects={view.shareProjects} act={act} />;
}

function Forest({ s, shareProjects, act }: { s: HostState; shareProjects: string[]; act: Act }) {
  const [openPlan, setOpenPlan] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const agents = s.members.reduce((n, m) => n + running(s.activity[m.id] ?? []).length, 0);
  const plan = s.plans.find((p) => p.id === openPlan) ?? null;
  return (
    <FrPage>
      <PageHeader
        title={s.org?.name || 'Forest'}
        subtitle={`${s.members.length} ${s.members.length === 1 ? 'member' : 'members'}, ${agents} ${agents === 1 ? 'agent' : 'agents'} running`}
        actions={<>
          {canWrite(s.me) && <Button icon={Plus} onClick={() => setAdding(true)}>New plan</Button>}
          <Button icon={Settings2} onClick={() => setSettings(true)}>Team settings</Button>
        </>}
      />
      <section className="fr-forest" aria-label="Team">
        <div className="fr-people" aria-label="Working now">
          {s.members.map((m) => <Person key={m.id} m={m} color={personColor(s.members, m.id)} activity={s.activity[m.id] ?? []} me={m.id === s.me?.id} />)}
        </div>
        <div className="fr-seam"><span className="fr-label">Team plans · {s.plans.length}</span></div>
        <div className="fr-lanes">
          {STATUSES.map((st) => {
            const items = s.plans.filter((p) => p.status === st);
            return (
              <div key={st} className="fr-lane" aria-label={STATUS_LABEL[st]}>
                <div className="fr-label fr-lane-head"><span className={`fr-dot is-${st}`} />{STATUS_LABEL[st]} · {items.length}</div>
                {items.map((p) => <PlanRow key={p.id} p={p} s={s} onOpen={() => setOpenPlan(p.id)} />)}
              </div>
            );
          })}
        </div>
      </section>
      {plan && <PlanSheet p={plan} s={s} act={act} onClose={() => setOpenPlan(null)} />}
      <NewPlan open={adding} act={act} onClose={() => setAdding(false)} />
      <TeamSettings open={settings} s={s} shareProjects={shareProjects} act={act} onClose={() => setSettings(false)} />
    </FrPage>
  );
}

function Person({ m, color, activity, me }: { m: Member; color: string; activity: Activity[]; me: boolean }) {
  const live = running(activity);
  return (
    <div className="fr-person" style={{ '--owner': color } as CSSProperties}>
      <div className="fr-person-head">
        <Mark color={color} />
        <div className="min-w-0">
          <div className="fr-title fr-ellip">{m.name}{me && <span className="fr-quiet"> (you)</span>}</div>
          <div className="fr-quiet">{m.role[0].toUpperCase() + m.role.slice(1)} · {live.length} running</div>
        </div>
      </div>
      {live.length ? live.map((a, i) => (
        <div key={a.sessionId ?? i} className="fr-agent" title={[a.project, a.tool, a.agent].filter(Boolean).join(' · ')}>
          <span className={`fr-dot ${dotOf(a.status)}`} />
          <div className="min-w-0">
            <div className="fr-body fr-ellip">{a.title || 'Untitled chat'}</div>
            <div className="fr-quiet fr-ellip">{[a.project, a.tool, a.status === 'waiting' ? 'needs approval' : null].filter(Boolean).join(' · ')}</div>
          </div>
        </div>
      )) : <div className="fr-meta">{activity.length ? 'Idle' : 'Away, no agents'}</div>}
    </div>
  );
}

function PlanRow({ p, s, onOpen }: { p: Plan; s: HostState; onOpen: () => void }) {
  const owner = s.members.find((m) => m.id === p.ownerId);
  const n = s.comments.filter((c) => c.planId === p.id).length;
  return (
    <button type="button" className="fr-plan" style={{ '--owner': personColor(s.members, p.ownerId) } as CSSProperties} onClick={onOpen}>
      <span className="fr-body">{p.title}</span>
      <span className="fr-plan-meta">
        <span className="fr-quiet fr-ellip">{owner?.name ?? 'Former member'}</span>
        {n > 0 && <span className="fr-quiet fr-count"><MessageSquare size={12} aria-hidden />{n}</span>}
      </span>
    </button>
  );
}

function Problem({ text }: { text: string | null }) {
  return text ? <p className="fr-error" role="alert">{text}</p> : null;
}

function PlanSheet({ p, s, act, onClose }: { p: Plan; s: HostState; act: Act; onClose: () => void }) {
  const [text, setText] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const edit = !!s.me && (p.ownerId === s.me.id || canManage(s.me));
  const owner = s.members.find((m) => m.id === p.ownerId);
  const comments = s.comments.filter((c) => c.planId === p.id);
  const send = async (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    const r = await act(`api/forest/plans/${p.id}/comments`, 'POST', { text });
    setErr(r);
    if (!r) setText('');
  };
  return (
    <GlassOverlay open onClose={onClose} label={p.title} className="fr-sheet">
      <div className="fr-sheet-body">
        <div className="fr-sheet-head">
          <Mark color={personColor(s.members, p.ownerId)} size={24} />
          <div className="min-w-0 flex-1">
            <h2 className="fr-title">{p.title}</h2>
            <div className="fr-quiet">{owner?.name ?? 'Former member'} · updated {new Date(p.updatedAt).toLocaleDateString()}</div>
          </div>
          {edit && <IconButton icon={Trash2} label="Delete plan" onClick={async () => { const r = await act(`api/forest/plans/${p.id}`, 'DELETE'); if (r) setErr(r); else onClose(); }} />}
        </div>
        {edit
          ? <Segmented label="Status" value={p.status} options={STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))} onChange={async (v: PlanStatus) => setErr(await act(`api/forest/plans/${p.id}`, 'PATCH', { status: v }))} />
          : <div className="fr-meta"><span className={`fr-dot is-${p.status}`} /> {STATUS_LABEL[p.status]}</div>}
        {p.body && <p className="fr-body fr-pre">{p.body}</p>}
        <div className="fr-label">Comments · {comments.length}</div>
        <div className="fr-comments">
          {comments.map((c) => {
            const who = s.members.find((m) => m.id === c.authorId);
            return (
              <div key={c.id} className="fr-comment">
                <Mark color={personColor(s.members, c.authorId)} size={18} />
                <div className="min-w-0">
                  <div className="fr-quiet">{who?.name ?? 'Former member'} · {new Date(c.ts).toLocaleString()}</div>
                  <div className="fr-body fr-pre">{c.text}</div>
                </div>
              </div>
            );
          })}
        </div>
        <form className="fr-row" onSubmit={send}>
          <input className="st-input" value={text} onChange={(e) => setText(e.target.value)} placeholder="Add a comment" aria-label="Add a comment" />
          <Button type="submit" variant="primary" disabled={!text.trim()}>Send</Button>
        </form>
        <Problem text={err} />
      </div>
    </GlassOverlay>
  );
}

function NewPlan({ open, act, onClose }: { open: boolean; act: Act; onClose: () => void }) {
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [status, setStatus] = useState<PlanStatus>('idea');
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => { if (open) { setTitle(''); setBody(''); setStatus('idea'); setErr(null); } }, [open]);
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    const r = await act('api/forest/plans', 'POST', { title, body, status });
    setBusy(false);
    if (r) setErr(r); else onClose();
  };
  return (
    <GlassOverlay open={open} onClose={onClose} label="New plan" className="fr-sheet">
      <form className="fr-sheet-body" onSubmit={save}>
        <h2 className="fr-title">New plan</h2>
        <input className="st-input" autoFocus value={title} onChange={(e) => setTitle(e.target.value)} placeholder="What the team should know you are doing" aria-label="Plan title" />
        <textarea className="st-input fr-textarea" value={body} onChange={(e) => setBody(e.target.value)} placeholder="Details (optional)" aria-label="Plan details" />
        <Segmented label="Status" value={status} options={STATUSES.map((v) => ({ value: v, label: STATUS_LABEL[v] }))} onChange={setStatus} />
        <Problem text={err} />
        <div className="fr-row fr-end">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={busy || !title.trim()}>Add plan</Button>
        </div>
      </form>
    </GlassOverlay>
  );
}

const ROLES: Role[] = ['admin', 'member', 'viewer'];
/** Invites that can still be used: uses left and not expired. */
const live = (list: Invite[] | undefined) => (list ?? []).filter((i) => i.usesLeft > 0 && Date.parse(i.expiresAt) > Date.now());

function TeamSettings({ open, s, shareProjects, act, onClose }: { open: boolean; s: HostState; shareProjects: string[]; act: Act; onClose: () => void }) {
  const manage = canManage(s.me);
  const projects = useProjects().projects.filter((p) => !p.archived && p.isLocal);
  const [instructions, setInstructions] = useState(s.org?.instructions ?? '');
  const [invites, setInvites] = useState<Invite[]>([]);
  const [newCode, setNewCode] = useState<string | null>(null);
  const [role, setRole] = useState<Role>('member');
  const [err, setErr] = useState<string | null>(null);
  const [leaveConfirm, setLeaveConfirm] = useState(false);
  const forestName = s.org?.name || 'Forest';
  useEffect(() => {
    if (!open) return;
    setInstructions(s.org?.instructions ?? ''); setNewCode(null); setErr(null);
    if (manage) void call<{ invites: Invite[] }>('api/forest/invites').then((r) => { if (r.ok) setInvites(live(r.data?.invites)); });
    // Only the open moment seeds the form; later polls must not overwrite what Josh is typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);
  const folderOf = (p: { folder: string | null; name: string }) => (p.folder ? p.folder.split(/[\\/]/).filter(Boolean).pop() ?? p.name : p.name);
  const share = (name: string, on: boolean) => act('api/forest/share', 'PUT', { projects: on ? [...shareProjects, name] : shareProjects.filter((x) => x !== name) }).then(setErr);
  const invite = async () => {
    const r = await call<{ code: string }>('api/forest/invites', 'POST', { role });
    if (!r.ok || !r.data) return setErr(r.error ?? 'Could not make an invite.');
    setNewCode(r.data.code);
    const l = await call<{ invites: Invite[] }>('api/forest/invites');
    if (l.ok) setInvites(live(l.data?.invites));
  };
  return (
    <GlassOverlay open={open} onClose={onClose} label="Team settings" className="fr-sheet fr-sheet-wide">
      <div className="fr-sheet-body">
        <h2 className="fr-title">Team settings</h2>
        <div className="fr-label">Instructions every agent loads</div>
        <textarea className="st-input fr-textarea" value={instructions} readOnly={!manage} onChange={(e) => setInstructions(e.target.value)} aria-label="Team instructions" placeholder={manage ? 'Rules every teammate\'s agent starts with' : 'No team instructions yet'} />
        {manage && <div className="fr-row fr-end"><Button variant="primary" disabled={instructions === (s.org?.instructions ?? '')} onClick={async () => setErr(await act('api/forest/org', 'PUT', { instructions }))}>Save instructions</Button></div>}

        <div className="fr-label">Projects you share</div>
        <p className="fr-quiet">Teammates see the title, status and current tool of your chats in these projects. Nothing else leaves this PC.</p>
        {projects.map((p) => {
          const name = folderOf(p);
          return (
            <label key={p.id + p.name} className="st-row fr-check">
              <span className="fr-body">{p.name}</span>
              <input type="checkbox" checked={shareProjects.includes(name)} onChange={(e) => void share(name, e.target.checked)} />
            </label>
          );
        })}

        {manage && <>
          <div className="fr-label">Invites</div>
          {invites.map((i) => (
            <div key={i.id} className="st-row">
              <span className="fr-body">{i.role}</span>
              <span className="fr-quiet">{i.usesLeft} left · ends {new Date(i.expiresAt).toLocaleDateString()}</span>
              <IconButton icon={Trash2} label="Remove invite" onClick={async () => { const r = await act(`api/forest/invites/${i.id}`, 'DELETE'); setErr(r); if (!r) setInvites((l) => l.filter((x) => x.id !== i.id)); }} />
            </div>
          ))}
          <div className="fr-row">
            <select className="st-input fr-select" value={role} onChange={(e) => setRole(e.target.value as Role)} aria-label="Invite role">
              {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
            </select>
            <Button icon={Plus} onClick={invite}>Make invite</Button>
          </div>
          {newCode && <p className="fr-body" role="status">Send this code: <code className="fr-code">{newCode}</code></p>}
        </>}

        <div className="fr-label">Members · {s.members.length}</div>
        {s.members.map((m) => (
          <div key={m.id} className="st-row">
            <span className="fr-row"><Mark color={personColor(s.members, m.id)} size={18} /><span className="fr-body">{m.name}</span></span>
            {s.me?.role === 'owner' && m.role !== 'owner'
              ? <span className="fr-row">
                  <select className="st-input fr-select" value={m.role} aria-label={`Role for ${m.name}`} onChange={async (e) => setErr(await act(`api/forest/members/${m.id}`, 'PATCH', { role: e.target.value }))}>
                    {ROLES.map((r) => <option key={r} value={r}>{r}</option>)}
                  </select>
                  <IconButton icon={Trash2} label={`Remove ${m.name}`} onClick={async () => setErr(await act(`api/forest/members/${m.id}`, 'DELETE'))} />
                </span>
              : <span className="fr-quiet">{m.role}</span>}
          </div>
        ))}
        <Problem text={err} />
        <div className="fr-row fr-end">
          <Button onClick={() => setLeaveConfirm(true)}>Leave Forest</Button>
          <Button variant="primary" onClick={onClose}>Done</Button>
        </div>
      </div>
      <GlassOverlay open={leaveConfirm} onClose={() => setLeaveConfirm(false)} label="Leave Forest" className="fr-sheet">
        <div className="fr-sheet-body">
          <h2 className="fr-title">Leave {forestName}?</h2>
          <p className="fr-meta">This Canopy stops sharing with the team. Your local projects stay on this PC.</p>
          <div className="fr-row fr-end">
            <Button onClick={() => setLeaveConfirm(false)}>Cancel</Button>
            <Button variant="primary" onClick={async () => { const r = await act('api/forest', 'DELETE'); if (r) { setErr(r); setLeaveConfirm(false); } else onClose(); }}>Leave {forestName}</Button>
          </div>
        </div>
      </GlassOverlay>
    </GlassOverlay>
  );
}

function JoinForest({ act }: { act: Act }) {
  const [hostUrl, setHostUrl] = useState('');
  const [code, setCode] = useState('');
  const [name, setName] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const join = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(await act('api/forest/join', 'POST', { hostUrl, code, name }));
    setBusy(false);
  };
  return (
    <FrPage>
      <PageHeader title="Forest" subtitle="A Forest is a shared space for a team: who is working on what, team plans, and team instructions every member's agents load. This Canopy is not in one yet." />
      <form className="fr-forest fr-join" onSubmit={join}>
        <CanopyMark size={40} />
        <h2 className="fr-title">Join a Forest</h2>
        <p className="fr-meta">Ask the Forest owner for the host address and an invite code. Nothing is shared until you pick projects in Team settings.</p>
        <p className="fr-meta">Working alone? You do not need a Forest. Starting one for a team means running the host once on a reachable machine:</p>
        <pre className="fr-code"><code>node server/forest/host.mjs init --name "Team" --owner "You"{'\n'}node server/forest/host.mjs</code></pre>
        <p className="fr-meta">init prints the owner token and a first invite code. Then join from here with that machine's address.</p>
        <input className="st-input" value={hostUrl} onChange={(e) => setHostUrl(e.target.value)} placeholder="Host address, for example http://forest-host:8791" aria-label="Host address" />
        <input className="st-input" value={code} onChange={(e) => setCode(e.target.value)} placeholder="Invite code" aria-label="Invite code" />
        <input className="st-input" value={name} onChange={(e) => setName(e.target.value)} placeholder="Your name" aria-label="Your name" />
        <Problem text={err} />
        <Button type="submit" variant="primary" disabled={busy || !hostUrl.trim() || !code.trim() || !name.trim()}>{busy ? 'Joining…' : 'Join'}</Button>
      </form>
    </FrPage>
  );
}
