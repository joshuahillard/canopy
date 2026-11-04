import { Circle, CircleCheck, CircleDot, CircleX, GitMerge, GitPullRequest, GitPullRequestClosed, GitPullRequestDraft, type LucideIcon } from 'lucide-react';
import type { InboxItem, InboxLabel } from '../connectors/inboxModel';
import { inboxItemRef, inboxItemStatus } from '../connectors/inboxFilters';
import { ago } from '../sidebarRows';
import { InboxProviderMark } from './InboxProviderMark';

export function statusIcon(item: InboxItem): LucideIcon {
  const s = inboxItemStatus(item);
  if (item.kind === 'linear') return s === 'Closed' ? (item.stateType === 'canceled' ? CircleX : CircleCheck) : Circle;
  if (item.kind === 'pr') return s === 'Merged' ? GitMerge : s === 'Closed' ? GitPullRequestClosed : s === 'Draft' ? GitPullRequestDraft : GitPullRequest;
  return s === 'Closed' ? CircleCheck : CircleDot;
}
export const kindLabel = (item: InboxItem) => (item.kind === 'pr' ? 'PR' : 'Issue');

const dot = (color: string) => (/^#?[0-9a-fA-F]{6}$/.test(color.trim()) ? `#${color.trim().replace(/^#/, '')}` : null);

export function InboxLabelChip({ label }: { label: InboxLabel }) {
  const c = dot(label.color);
  return <span className="inline-flex min-w-0 max-w-[10rem] items-center gap-1 rounded-[var(--r-chip)] bg-[var(--hover)] px-1.5 text-[length:var(--fs-chip)] text-[color:var(--text-2)]">
    {c && <span aria-hidden className="size-1.5 shrink-0 rounded-full" style={{ backgroundColor: c }} />}
    <span className="min-w-0 truncate">{label.name}</span>
  </span>;
}

export function InboxMiniCard({ item, active, unseen, onSelect }: { item: InboxItem; active: boolean; unseen: boolean; onSelect: () => void }) {
  const Status = statusIcon(item);
  const ref = inboxItemRef(item);
  return <button type="button" aria-current={active ? 'true' : undefined} onClick={onSelect}
    className={`flex w-full flex-col gap-1 rounded-[var(--r-control)] px-3 py-2 text-left transition-colors hover:bg-[var(--hover)] ${active ? 'bg-[var(--hover)]' : ''}`}>
    <span className="flex min-w-0 items-center gap-1.5 text-[length:var(--fs-meta)] text-[color:var(--text-2)]">
      <InboxProviderMark provider={item.provider} size={14} />
      <Status size={13} aria-hidden className="shrink-0" />
      <span className="min-w-0 flex-1 truncate">{kindLabel(item)} · {ref}</span>
      <span className="shrink-0">{ago(Date.parse(item.updatedAt) || Date.now(), Date.now())}</span>
      {unseen && <span className="aw-unread-dot" style={{ margin: 0 }} role="img" aria-label="Unread" />}
    </span>
    <span className={`line-clamp-1 break-words text-[length:var(--fs-title)] text-[color:var(--text-primary)] ${unseen ? 'font-semibold' : 'font-medium'}`}>{item.title}</span>
    <span className="flex min-w-0 items-center gap-2">
      <span className="min-w-0 flex-1 truncate text-[length:var(--fs-chip)] text-[color:var(--text-quiet)]">{item.provider === 'linear' ? item.teamName || item.repo : item.repo}</span>
      {item.labels.slice(0, 2).map((l) => <InboxLabelChip key={l.name} label={l} />)}
    </span>
  </button>;
}
