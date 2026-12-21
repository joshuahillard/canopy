import { lazy } from 'react';

export const Home = lazy(() => import('./Home').then((m) => ({ default: m.Home })));
export const NewChatPage = lazy(() => import('./NewSession').then((m) => ({ default: m.NewChatPage })));
export const Settings = lazy(() => import('./Settings').then((m) => ({ default: m.Settings })));
export const ForestPage = lazy(() => import('./forest/ForestPage').then((m) => ({ default: m.ForestPage })));
export const InfraPage = lazy(() => import('./infra/InfraPage').then((m) => ({ default: m.InfraPage })));
export const CloudPage = lazy(() => import('./cloud/CloudPage').then((m) => ({ default: m.CloudPage })));
export const BreezePage = lazy(() => import('./breeze/BreezePage').then((m) => ({ default: m.BreezePage })));
export const AutomationsPage = lazy(() => import('./automations/AutomationsPage').then((m) => ({ default: m.AutomationsPage })));
export const InboxPage = lazy(() => import('./inbox/InboxView').then((m) => ({ default: m.InboxPage })));
export const Board = lazy(() => import('./board/Board').then((m) => ({ default: m.Board }))); // board lane
export const CustomersPage = lazy(() => import('./customers/CustomersPage').then((m) => ({ default: m.CustomersPage })));

// Same blocks as the boot skeleton in index.html (styles in ui/boot.css), so a page swap does not move anything.
export const pageFallback = (
  <div className="aw-boot-home" role="status">
    <span className="aw-sk aw-boot-title" /><span className="aw-sk aw-boot-sub" />
    <div className="aw-boot-tiles" aria-hidden><span /><span /><span /><span /></div>
    <span className="aw-sk aw-boot-panel" />
    <span className="sr-only">Loading…</span>
  </div>
);
export const chatFallback = (
  <div className="aw-boot-chat" role="status">
    <div className="aw-boot-chat-head" aria-hidden><span className="aw-sk aw-boot-chat-title" /><span className="aw-sk aw-boot-chat-meta" /></div>
    <div className="aw-boot-chat-log" aria-hidden>
      <span className="aw-sk aw-boot-bubble" />
      <span className="aw-sk" style={{ width: '92%' }} /><span className="aw-sk" style={{ width: '84%' }} /><span className="aw-sk" style={{ width: '60%' }} />
    </div>
    <span className="aw-sk aw-boot-composer" aria-hidden />
    <span className="sr-only">Loading chat…</span>
  </div>
);
