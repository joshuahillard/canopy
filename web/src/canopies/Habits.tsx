import { ExternalLink, Workflow, Zap } from 'lucide-react';
import { Button } from '../ui';
import { PAUSED, nextLine, runLink, statusWord, whatItDoes, type StatusTone } from '../automations/model';
import { whenLabel, type Habit } from './api';

// On screen a habit is called a season; the code keeps the old name.

/** Open the Seasons page, optionally on one Canopy and one season. The page reads the query itself. */
export function openSeasons(canopy?: string | null, id?: string) {
  const q = new URLSearchParams({ view: 'automations' });
  if (canopy) q.set('canopy', canopy);
  if (id) q.set('id', id);
  history.pushState(null, '', `?${q}`);
  window.dispatchEvent(new PopStateEvent('popstate'));
}

const DOT: Record<StatusTone, string> = { ok: 'posted', quiet: 'quiet', warn: 'waiting', bad: 'failed', live: 'running', none: 'quiet' };
const Dot = ({ tone }: { tone: string }) => <span className={`cn-odot is-${tone}`} aria-hidden="true" />;

export type Bucket = 'upcoming' | 'watching' | 'paused';
/** Each season lands in exactly one bucket. Paused wins; then a due time makes it Upcoming; the rest are watching. */
export const bucketOf = (h: Pick<Habit, 'enabled' | 'nextDue'>): Bucket => !h.enabled ? 'paused' : h.nextDue ? 'upcoming' : 'watching';

function SeasonRow({ h, canopy }: { h: Habit; canopy: string }) {
  const last = h.lastRun, st = statusWord(last), link = last ? runLink(last) : null;
  return (
    <div className="cn-habit">
      <button type="button" className="cn-habit-main" onClick={() => openSeasons(canopy, h.id)}>
        <span className="cn-item-top"><span className="cn-row-title">{h.name}</span><span className="cn-meta">{last ? whenLabel(last.startedAt) : ''}</span></span>
        <span className="cn-text cn-clamp">{whatItDoes(h)}</span>
        <span className="cn-meta">{nextLine(h)}</span>
        <span className="cn-habit-status"><Dot tone={h.enabled ? DOT[st.tone] : 'paused'} /><span className={st.tone === 'bad' || st.tone === 'warn' ? 'cn-text' : 'cn-meta'}>{st.word}</span></span>
      </button>
      {link && <Button variant="ghost" icon={ExternalLink} onClick={() => { if (link.kind === 'url') window.open(link.href, '_blank', 'noopener'); else { history.pushState(null, '', link.href); window.dispatchEvent(new PopStateEvent('popstate')); } }}>Open last run</Button>}
    </div>
  );
}

/** This Canopy's seasons, read only. Editing, running and creating happen on the Seasons page. */
export function HabitsToday({ habits, canopy }: { habits: Habit[]; canopy: string }) {
  if (habits.length === 0) {
    return (
      <div className="cn-empty">
        <Zap size={24} aria-hidden="true" />
        <h3 className="cn-title">No seasons yet</h3>
        <p className="cn-meta">A season is something this Canopy does on a schedule, like a morning check, and only tells you when it matters.</p>
        <Button variant="primary" icon={Workflow} onClick={() => openSeasons(canopy)}>Manage in Seasons</Button>
      </div>
    );
  }
  const by = (b: Bucket) => habits.filter((h) => bucketOf(h) === b).sort((a, c) => String(a.nextDue ?? a.name).localeCompare(String(c.nextDue ?? c.name)));
  const sections: { b: Bucket; title: string; empty?: string }[] = [
    { b: 'upcoming', title: 'Upcoming', empty: 'Nothing scheduled.' }, { b: 'watching', title: 'Watching' }, { b: 'paused', title: PAUSED },
  ];
  return (
    <>
      <div className="cn-pane-head"><h3 className="cn-title grow">Seasons</h3><Button icon={Workflow} onClick={() => openSeasons(canopy)}>Manage in Seasons</Button></div>
      {sections.map(({ b, title, empty }) => {
        const list = by(b);
        if (!list.length && !empty) return null;
        return (
          <section key={b} className="cn-block" data-bucket={b}><h4 className="cn-label">{title}</h4>
            {list.length === 0 && <p className="cn-meta">{empty}</p>}
            {list.map((h) => <SeasonRow key={h.id} h={h} canopy={canopy} />)}
          </section>
        );
      })}
    </>
  );
}
