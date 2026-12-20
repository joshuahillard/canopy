import { Circle, CircleCheck, CircleDot, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { inboxItemRef, inboxItemStatus } from '../connectors/inboxFilters';
import type { InboxItem, InboxLabel } from '../connectors/inboxModel';
import { safeHref } from '../safeHref';
import { ago } from '../sidebarRows';
import { meetingSpan } from './DayView';
import { InboxProviderMark } from './InboxProviderMark';

export function statusIcon(item: InboxItem): LucideIcon {
  const s = inboxItemStatus(item);
  if (item.provider === 'linear') return s === 'Closed' ? (item.stateType === 'canceled' ? CircleX : CircleCheck) : Circle;
  if (item.kind === 'pr') return s === 'Merged' ? GitMerge : s === 'Closed' ? GitPullRequestClosed : s === 'Draft' ? GitPullRequestDraft : GitPullRequest;
  return s === 'Closed' ? CircleCheck : CircleDot;
}

export const kindLabel = (item: InboxItem) => (item.kind === 'pr' ? 'PR' : item.provider === 'github' || item.provider === 'linear' ? 'Issue' : item.meeting ? 'Meeting' : item.mail ? 'Email' : 'Item');

export function InboxLabelChip({ label }: { label: InboxLabel }) {
  const hex = /^#?[0-9a-f]{6}$/i.test(label.color) ? `#${label.color.replace('#', '')}` : '';
  return (
    <span className="inline-flex max-w-[10rem] items-center gap-1 rounded-[var(--r-chip)] bg-[var(--hover)] px-1.5 text-[length:var(--fs-chip)] text-[var(--text-2)]">
      {hex && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ background: hex }} />}
      <span className="truncate">{label.name}</span>
    </span>
  );
}

interface CardProps { item: InboxItem; active: boolean; unseen: boolean; onSelect: () => void }

export function InboxMiniCard({ item, active, unseen, onSelect }: CardProps) {
  const Icon = statusIcon(item);
  const where = item.provider === 'linear' ? item.teamName || item.repo : item.repo;
  const time = Date.parse(item.updatedAt) || Date.now();
  return (
    <button type="button" onClick={onSelect} aria-current={active ? 'true' : undefined}
      className={`flex w-full flex-col gap-1 rounded-[var(--r-control)] px-3 py-2 text-left hover:bg-[var(--hover)] ${active ? 'bg-[var(--hover)]' : ''}`}>
      <span className="flex items-center gap-1.5 text-[length:var(--fs-meta)] text-[var(--text-2)]">
        <InboxProviderMark provider={item.provider} size={13} />
        <Icon size={13} aria-hidden />
        <span className="min-w-0 flex-1 truncate">{[kindLabel(item), inboxItemRef(item)].filter(Boolean).join(' · ')}</span>
        <span className="shrink-0">{item.meeting ? meetingSpan(item.meeting) : ago(time, Date.now())}</span>
        {unseen && <span className="aw-unread-dot" role="img" aria-label="Unread" />}
      </span>
      <span className={`line-clamp-1 text-[length:var(--fs-body)] text-[var(--text)] ${unseen ? 'font-semibold' : ''}`}>{item.title}</span>
      <span className="flex items-center gap-1.5 text-[length:var(--fs-meta)]">
        <span className="min-w-0 truncate text-[var(--text-3)]">{where}</span>
        {item.labels.slice(0, 2).map((l) => <InboxLabelChip key={l.name} label={l} />)}
      </span>
    </button>
  );
}

/** A queued Linear comment draft. After posting, `posted` holds the comment url. */
export function DraftCard({ item, active, posted, onSelect }: { item: InboxItem; active: boolean; posted?: string; onSelect: () => void }) {
  const href = posted ? safeHref(posted) : '';
  return (
    <div className={`flex flex-col gap-1 rounded-[var(--r-control)] px-3 py-2 hover:bg-[var(--hover)] ${active ? 'bg-[var(--hover)]' : ''}`}>
      <button type="button" onClick={onSelect} aria-current={active ? 'true' : undefined} className="flex flex-col gap-1 text-left">
        <span className="flex items-center gap-1.5 text-[length:var(--fs-meta)] text-[var(--text-2)]">
          <InboxProviderMark provider="linear" size={13} />
          <span className="min-w-0 flex-1 truncate">Draft for {item.identifier}</span>
          <span className="rounded-[var(--r-chip)] bg-[var(--hover)] px-1.5 text-[length:var(--fs-chip)]">{posted ? 'Posted' : item.reason}</span>
          <span className="shrink-0">{ago(Date.parse(item.updatedAt) || Date.now(), Date.now())}</span>
        </span>
        <span className="line-clamp-1 text-[length:var(--fs-body)] text-[var(--text)]">{item.title}</span>
      </button>
      {href && <a className="text-[length:var(--fs-meta)] text-[var(--text)] underline" href={href} target="_blank" rel="noreferrer">Open the comment</a>}
    </div>
  );
}
