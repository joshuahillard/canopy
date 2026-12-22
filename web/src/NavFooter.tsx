import type { ReactNode } from 'react';
import { CircleHelp, Download, LogOut, Settings } from 'lucide-react';
import { IconButton } from './ui';
import { TEAM, signOut, useTeamMe } from './team';
import { COMMAND_EVENT } from './useShortcuts';
import { UPDATE_OPEN_EVENT, useAppUpdate } from './updates/useAppUpdate';

/** Quiet icon cluster at the foot of the nav: settings, help, update, version, and the status strip. */
export function NavFooter(p: { settingsOpen: boolean; onSettings: () => void; status?: ReactNode }) {
  const version = window.__CANOPY_SHELL__?.version ?? null;
  const { doc, needsSignIn } = useAppUpdate(version);
  const offered = !!doc || needsSignIn;
  const me = useTeamMe();
  return (
    <div className="aw-nav-footer">
      {TEAM && me && <div className="aw-nav-footer-me"><span>{me.name || me.email}</span> <span className="capitalize">{me.role}</span></div>}
      <div className="aw-nav-footer-row">
        {!TEAM && <IconButton icon={Settings} label="Settings" data-nav-id="settings" aria-current={p.settingsOpen ? 'page' : undefined} onClick={p.onSettings} />}
        {TEAM && <IconButton icon={LogOut} label="Sign out" onClick={() => void signOut()} />}
        <IconButton icon={CircleHelp} label="Help and shortcuts" onClick={() => window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { id: 'app.help' } }))} />
        {offered && (
          <span className="aw-nav-footer-upd">
            <IconButton icon={Download} label={doc ? `Update to ${doc.version}` : 'Sign in to get updates'} data-nav-id="update" onClick={() => window.dispatchEvent(new Event(UPDATE_OPEN_EVENT))} />
            <span className="aw-nav-footer-dot" aria-hidden />
          </span>
        )}
        {p.status && <div className="aw-nav-footer-status">{p.status}</div>}
        {version && <span className="aw-nav-footer-ver">v{version}</span>}
      </div>
    </div>
  );
}
