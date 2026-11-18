import { useEffect, useRef, useState, type ReactNode } from 'react';
import { CalendarDays, Mail, MapPin, MessagesSquare, Users, Video } from 'lucide-react';
import type { InboxItem } from '../connectors/inboxModel';
import { inboxKey } from '../connectors/inboxSeen';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { Panel, Segmented } from '../ui';

// Today's meetings beside the mail list, for a connector whose items carry `meeting` and `mail`.
type DayLayout = 'agenda' | 'timeline';
const LAYOUT_KEY = 'canopy.inbox.day';
const savedLayout = (): DayLayout => { try { return localStorage.getItem(LAYOUT_KEY) === 'timeline' ? 'timeline' : 'agenda'; } catch { return 'agenda'; } };

const HOUR = 3_600_000;
const HOUR_PX = 56;
const time = (iso: string) => new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
export const meetingSpan = (m: NonNullable<InboxItem['meeting']>) => (m.allDay ? 'All day' : `${time(m.start)} to ${time(m.end)}`);
// "12:30 to 1:30 PM": the start drops its AM or PM when the end shares it.
const clock = new Intl.DateTimeFormat([], { hour: 'numeric', minute: '2-digit' });
export const shortSpan = (m: NonNullable<InboxItem['meeting']>) => {
  const [s, e] = [clock.formatToParts(new Date(m.start)), clock.formatToParts(new Date(m.end))];
  const period = (p: Intl.DateTimeFormatPart[]) => p.find((x) => x.type === 'dayPeriod')?.value;
  const text = (p: Intl.DateTimeFormatPart[]) => p.map((x) => x.value).join('');
  const start = period(s) && period(s) === period(e) ? text(s.filter((x) => x.type !== 'dayPeriod')).trim() : text(s);
  return `${start} to ${text(e)}`;
};
const minutes = (m: NonNullable<InboxItem['meeting']>) => Math.round((Date.parse(m.end) - Date.parse(m.start)) / 60_000);
const length = (n: number) => (n < 60 ? `${n} min` : n % 60 ? `${Math.floor(n / 60)} h ${n % 60} min` : `${n / 60} h`);

interface Props { items: InboxItem[]; selected: string; seen: (i: InboxItem) => boolean; onSelect: (key: string) => void; onNewDay?: () => void; now?: number }

function Column({ icon, title, meta, action, children }: { icon: ReactNode; title: string; meta: string; action?: ReactNode; children: ReactNode }) {
  return (
    <Panel glass padded={false} className="flex min-h-0 min-w-0 flex-col">
      <header className="flex items-baseline gap-2 px-4 pb-2 pt-3">
        <span className="self-center text-[var(--text-2)]">{icon}</span>
        <h2 className="text-[length:var(--fs-title)] font-semibold text-[var(--text)]">{title}</h2>
        <span className="text-[length:var(--fs-meta)] text-[var(--text-2)]">{meta}</span>
        {action && <span className="ml-auto self-center">{action}</span>}
      </header>
      <div className="min-h-0 flex-1 overflow-y-auto px-2 pb-2">{children}</div>
    </Panel>
  );
}

function Join({ url }: { url: string }) {
  const href = safeHref(url);
  return href ? <a href={href} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()} className="nk-btn nk-btn-primary !h-7 shrink-0"><Video size={14} aria-hidden />Join</a> : null;
}

const Initials = ({ names }: { names: string[] }) => (
  <span className="flex items-center" aria-label={`${names.length} attendees`}>
    {names.slice(0, 4).map((n) => (
      <span key={n} title={n} className="-ml-1 grid size-5 place-items-center rounded-full border border-[var(--border)] bg-[var(--panel)] text-[length:var(--fs-floor)] text-[var(--text-2)] first:ml-0">{n.trim()[0]?.toUpperCase()}</span>
    ))}
    {names.length > 4 && <span className="ml-1 text-[length:var(--fs-meta)] text-[var(--text-2)]">+{names.length - 4}</span>}
  </span>
);

function MailRow({ item, active, unseen, onSelect }: { item: InboxItem; active: boolean; unseen: boolean; onSelect: () => void }) {
  const m = item.mail;
  const unread = !!m?.unread;
  return (
    <button type="button" onClick={onSelect} aria-current={active ? 'true' : undefined}
      className={`flex w-full flex-col gap-0.5 rounded-[var(--r-control)] px-3 py-2 text-left hover:bg-[var(--hover)] ${active ? 'bg-[var(--hover)]' : ''}`}>
      <span className="flex items-center gap-2">
        <span className={`min-w-0 flex-1 truncate text-[length:var(--fs-body)] ${unread ? 'font-semibold text-[var(--text)]' : 'text-[var(--text-2)]'}`}>{m?.from || item.author}</span>
        {(m?.messages ?? 1) > 1 && <span className="flex items-center gap-1 text-[length:var(--fs-meta)] tabular-nums text-[var(--text-2)]" aria-label={`${m!.messages} messages`}><MessagesSquare size={12} aria-hidden />{m!.messages}</span>}
        <span className="shrink-0 text-[length:var(--fs-meta)] tabular-nums text-[var(--text-2)]">{ago(Date.parse(item.updatedAt) || Date.now(), Date.now())}</span>
        {unseen && <span className="aw-unread-dot" role="img" aria-label="New" />}
      </span>
      <span className={`truncate text-[length:var(--fs-body)] text-[var(--text)] ${unread ? 'font-semibold' : ''}`}>{item.title}</span>
      {m?.snippet && <span className="line-clamp-2 text-[length:var(--fs-meta)] text-[var(--text-2)]">{m.snippet}</span>}
    </button>
  );
}

// Overlapping meetings share the width: each gets a lane, and a cluster splits evenly across its lanes.
function lanes(ms: InboxItem[]) {
  const out = new Map<string, { lane: number; of: number }>();
  let cluster: InboxItem[] = [], ends: number[] = [], clusterEnd = 0;
  const close = () => { for (const i of cluster) out.get(inboxKey(i))!.of = ends.length; cluster = []; ends = []; };
  for (const i of ms) {
    const s = Date.parse(i.meeting!.start), e = Date.parse(i.meeting!.end);
    if (s >= clusterEnd) close();
    let lane = ends.findIndex((end) => end <= s);
    if (lane < 0) lane = ends.push(e) - 1; else ends[lane] = e;
    out.set(inboxKey(i), { lane, of: 0 });
    cluster.push(i);
    clusterEnd = Math.max(clusterEnd, e);
  }
  close();
  return out;
}

function Timeline({ meetings, selected, onSelect, now }: { meetings: InboxItem[]; selected: string; onSelect: (k: string) => void; now: number }) {
  const timed = meetings.filter((i) => !i.meeting!.allDay);
  const day = new Date(now); day.setHours(0, 0, 0, 0);
  const first = Math.min(8, ...timed.map((i) => new Date(i.meeting!.start).getHours()));
  const last = Math.max(18, ...timed.map((i) => Math.ceil((Date.parse(i.meeting!.end) - day.getTime()) / HOUR)));
  const top = (iso: string | number) => ((typeof iso === 'number' ? iso : Date.parse(iso)) - day.getTime() - first * HOUR) / HOUR * HOUR_PX;
  const lane = lanes(timed);
  const hours = Array.from({ length: last - first + 1 }, (_, n) => first + n);
  return (
    <div className="relative ml-14 mr-2 mt-4" style={{ height: (last - first) * HOUR_PX }}>
      {hours.map((h) => (
        <div key={h} className="absolute inset-x-0 border-t border-[var(--border)]" style={{ top: (h - first) * HOUR_PX }}>
          <span className="absolute -left-14 -top-2 w-12 text-right text-[length:var(--fs-meta)] tabular-nums text-[var(--text-2)]">{new Date(2000, 0, 1, h).toLocaleTimeString([], { hour: 'numeric' })}</span>
        </div>
      ))}
      {now >= day.getTime() + first * HOUR && now <= day.getTime() + last * HOUR && (
        <div aria-label={`Now, ${time(new Date(now).toISOString())}`} className="pointer-events-none absolute inset-x-0 h-px bg-[var(--accent)]" style={{ top: top(now) }}>
          <span className="absolute -left-1 -top-1 size-2 rounded-full bg-[var(--accent)]" />
        </div>
      )}
      {timed.map((i) => {
        const m = i.meeting!, k = inboxKey(i), l = lane.get(k)!;
        const h = Math.max(top(m.end) - top(m.start), 26);
        const past = Date.parse(m.end) <= now, live = !past && Date.parse(m.start) <= now;
        return (
          <button key={k} type="button" onClick={() => onSelect(k)} aria-current={selected === k ? 'true' : undefined}
            className={`absolute flex flex-col overflow-hidden rounded-[var(--r-control)] border px-2 py-1 text-left transition-colors hover:bg-[var(--hover)] ${selected === k ? 'border-[var(--accent)] bg-[var(--hover)]' : live ? 'border-[var(--accent)] bg-[var(--panel)]' : 'border-[var(--border)] bg-[var(--panel)]'}`}
            style={{ top: top(m.start) + 1, height: h - 2, left: `calc(${(l.lane / l.of) * 100}% + 2px)`, width: `calc(${100 / l.of}% - 4px)` }}>
            <span className={`truncate text-[length:var(--fs-body)] ${past ? 'text-[var(--text-2)]' : 'font-semibold text-[var(--text)]'}`}>{i.title}</span>
            {h > 40 && <span className="truncate text-[length:var(--fs-meta)] text-[var(--text-2)]">{shortSpan(m)}{l.of === 1 && m.attendees.length ? ` · ${m.attendees.length} people` : ''}</span>}
            {h > 64 && m.location && <span className="truncate text-[length:var(--fs-meta)] text-[var(--text-2)]">{m.location}</span>}
          </button>
        );
      })}
    </div>
  );
}

function MeetingCard({ item, active, now, onSelect }: { item: InboxItem; active: boolean; now: number; onSelect: () => void }) {
  const m = item.meeting!;
  const past = !m.allDay && Date.parse(m.end) <= now;
  return (
    <div role="button" tabIndex={0} onClick={onSelect} onKeyDown={(e) => { if (e.target === e.currentTarget && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); onSelect(); } }} aria-current={active ? 'true' : undefined}
      className={`flex cursor-pointer gap-3 rounded-[var(--r-control)] px-3 py-2.5 hover:bg-[var(--hover)] ${active ? 'bg-[var(--hover)]' : ''}`}>
      <div className="w-20 shrink-0 text-[length:var(--fs-meta)] tabular-nums text-[var(--text-2)]">
        {m.allDay ? 'All day' : <><div className={past ? '' : 'text-[var(--text)]'}>{time(m.start)}</div><div>{length(minutes(m))}</div></>}
      </div>
      <div className="flex min-w-0 flex-1 flex-col gap-1">
        <span className={`truncate text-[length:var(--fs-body)] ${past ? 'text-[var(--text-2)]' : 'font-semibold text-[var(--text)]'}`}>{item.title}</span>
        <span className="flex min-w-0 items-center gap-3 text-[length:var(--fs-meta)] text-[var(--text-2)]">
          {m.attendees.length > 0 && <Initials names={m.attendees} />}
          {m.location && <span className="flex min-w-0 items-center gap-1"><MapPin size={12} aria-hidden className="shrink-0" /><span className="truncate">{m.location}</span></span>}
          {!m.location && !m.attendees.length && item.author && <span className="flex items-center gap-1"><Users size={12} aria-hidden />{item.author}</span>}
        </span>
      </div>
      {!past && !m.allDay && <Join url={m.joinUrl} />}
    </div>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-2 first:mt-0">
      <h3 className="px-3 pb-1 pt-2 text-[length:var(--fs-meta)] font-semibold text-[var(--text-2)]">{title}</h3>
      {children}
    </section>
  );
}

export function DayView({ items, selected, seen, onSelect, onNewDay, now: fixedNow }: Props) {
  const [tick, setTick] = useState(Date.now);
  useEffect(() => { if (fixedNow !== undefined) return; const t = setInterval(() => setTick(Date.now()), 30_000); return () => clearInterval(t); }, [fixedNow]);
  const now = fixedNow ?? tick;
  const [layout, setLayout] = useState(savedLayout);
  const pick = (l: DayLayout) => { setLayout(l); try { localStorage.setItem(LAYOUT_KEY, l); } catch { /* private mode: the choice lasts this session */ } };
  const meetings = items.filter((i) => i.meeting).sort((a, b) => a.meeting!.start.localeCompare(b.meeting!.start));
  const mail = items.filter((i) => !i.meeting).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const unread = mail.filter((i) => i.mail?.unread).length;
  const today = new Date(now).toLocaleDateString([], { weekday: 'long', month: 'long', day: 'numeric' });
  const firstDay = useRef(today);
  useEffect(() => { if (today !== firstDay.current) { firstDay.current = today; onNewDay?.(); } }, [today, onNewDay]);
  const left = meetings.filter((i) => !i.meeting!.allDay && Date.parse(i.meeting!.end) > now).length;
  const rows = (list: InboxItem[]) => list.map((i) => <MailRow key={inboxKey(i)} item={i} active={selected === inboxKey(i)} unseen={seen(i)} onSelect={() => onSelect(inboxKey(i))} />);
  const card = (i: InboxItem) => <MeetingCard key={inboxKey(i)} item={i} now={now} active={selected === inboxKey(i)} onSelect={() => onSelect(inboxKey(i))} />;

  const dayStart = new Date(now); dayStart.setHours(0, 0, 0, 0);
  const groups: [string, InboxItem[]][] = layout === 'agenda'
    ? [['Now', meetings.filter((i) => !i.meeting!.allDay && Date.parse(i.meeting!.start) <= now && Date.parse(i.meeting!.end) > now)],
      ['All day', meetings.filter((i) => i.meeting!.allDay)],
      ['Later today', meetings.filter((i) => !i.meeting!.allDay && Date.parse(i.meeting!.start) > now)],
      ['Earlier today', meetings.filter((i) => !i.meeting!.allDay && Date.parse(i.meeting!.end) <= now)]]
    : [];
  const mailGroups: [string, InboxItem[]][] = [['Today', mail.filter((i) => Date.parse(i.updatedAt) >= dayStart.getTime())], ['Earlier', mail.filter((i) => Date.parse(i.updatedAt) < dayStart.getTime())]];

  return (
    <>
      <Column icon={<CalendarDays size={16} aria-hidden />} title={today} meta={`${meetings.length} meetings · ${left} left`}
        action={<Segmented label="Calendar layout" value={layout} onChange={pick} options={[{ value: 'agenda', label: 'Agenda' }, { value: 'timeline', label: 'Timeline' }]} />}>
        {!meetings.length && <p className="p-3 text-[var(--text-2)]">No meetings today.</p>}
        {layout === 'timeline' ? <>
          {meetings.some((i) => i.meeting!.allDay) && <div className="flex flex-wrap gap-1.5 px-2 pt-1">{meetings.filter((i) => i.meeting!.allDay).map((i) => (
            <button key={inboxKey(i)} type="button" onClick={() => onSelect(inboxKey(i))} className="rounded-[var(--r-chip)] border border-[var(--border)] px-2 py-0.5 text-[length:var(--fs-meta)] text-[var(--text)] hover:bg-[var(--hover)]">{i.title}</button>
          ))}</div>}
          <Timeline meetings={meetings} selected={selected} onSelect={onSelect} now={now} />
        </> : groups.filter(([, l]) => l.length).map(([t, l]) => <Group key={t} title={t}>{l.map(card)}</Group>)}
      </Column>
      <Column icon={<Mail size={16} aria-hidden />} title="Mail" meta={`${mail.length} threads · ${unread} unread`}>
        {!mail.length && <p className="p-3 text-[var(--text-2)]">No mail matches the saved search.</p>}
        {mailGroups.filter(([, l]) => l.length).map(([t, l]) => <Group key={t} title={t}>{rows(l)}</Group>)}
      </Column>
    </>
  );
}
