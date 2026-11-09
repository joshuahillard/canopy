// The phone's bottom bar. The desktop pages stay the same; at phone width they are reached from here,
// and Chats opens the full sidebar (search, pages, projects and their chats) as a drawer.
import { Inbox, KanbanSquare, LayoutDashboard, MessagesSquare, SquarePen, type LucideIcon } from 'lucide-react';

export type PhonePage = 'new' | 'dashboard' | 'inbox' | 'board' | null;

export function PhoneBar({ page, chatsOpen, waiting, onNewChat, onDashboard, onChats, onInbox, onBoard }: {
  page: PhonePage; chatsOpen: boolean; waiting: number;
  onNewChat: () => void; onDashboard: () => void; onChats: () => void; onInbox?: () => void; onBoard?: () => void;
}) {
  const items: { id: string; label: string; Icon: LucideIcon; on: boolean; run?: () => void; badge?: number }[] = [
    { id: 'new', label: 'New chat', Icon: SquarePen, on: page === 'new' && !chatsOpen, run: onNewChat },
    { id: 'dashboard', label: 'Dashboard', Icon: LayoutDashboard, on: page === 'dashboard' && !chatsOpen, run: onDashboard },
    { id: 'chats', label: 'Chats', Icon: MessagesSquare, on: chatsOpen, run: onChats, badge: waiting },
    { id: 'inbox', label: 'Inbox', Icon: Inbox, on: page === 'inbox' && !chatsOpen, run: onInbox },
    { id: 'board', label: 'Board', Icon: KanbanSquare, on: page === 'board' && !chatsOpen, run: onBoard },
  ];
  return (
    <nav aria-label="Phone" className="ph-bar cg-glass">
      {items.filter((x) => x.run).map(({ id, label, Icon, on, run, badge }) => (
        <button key={id} type="button" className="ph-bar-btn" aria-label={badge ? `${label}, ${badge} waiting on you` : label} aria-current={on ? 'page' : undefined} onClick={run}>
          <span className="ph-bar-icon"><Icon size={20} aria-hidden />{!!badge && <span className="ph-bar-badge" aria-hidden>{badge}</span>}</span>
          <span className="ph-bar-label">{label}</span>
        </button>
      ))}
    </nav>
  );
}
