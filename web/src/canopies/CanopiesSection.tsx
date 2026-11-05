import { CanopyLogo } from './CanopyLogo';
import { nextLabel, useCanopyChat, useCanopies, shortWhen, type CanopySummary } from './api';
import { openCanopy, useCanopyRoute } from './route';

function Runs({ id }: { id: string }) {
  const [chat] = useCanopyChat(id);
  if (!chat?.runs.length) return null;
  return (
    <div className="cn-tree">
      {chat.runs.map((r) => (
        <button key={r.sessionId} type="button" className="cn-side-run" onClick={() => document.getElementById(`cn-run-${r.sessionId}`)?.scrollIntoView({ block: 'center' })}>
          <span className="truncate">{r.title}</span>
          <span className="cn-quiet">{shortWhen(r.startedAt)}</span>
        </button>
      ))}
    </div>
  );
}

function Row({ c, selected }: { c: CanopySummary; selected: boolean }) {
  const next = nextLabel(c.nextRun);
  return (
    <>
      <button type="button" data-nav aria-current={selected ? 'page' : undefined} title={`${c.name}: ${c.job ?? ''}`} className={`cn-side-row${selected ? ' is-on' : ''}`} onClick={() => openCanopy(c.id)}>
        <CanopyLogo color={c.color} size={28} />
        <span className="min-w-0 grow">
          <span className="cn-side-name">{c.name}<span className={`cn-dot${c.busy ? ' is-busy' : ''}`} aria-hidden /></span>
          {c.job && <span className="cn-side-job">{c.job}</span>}
          <span className="cn-quiet">{c.busy ? 'Running now' : 'Idle'}{next ? ` · next ${next}` : ''}</span>
        </span>
      </button>
      {selected && <Runs id={c.id} />}
    </>
  );
}

/** The Canopies section above projects. Hidden when there are none. */
export function CanopiesSection({ compact, settingsOpen }: { compact: boolean; settingsOpen?: boolean }) {
  const [data] = useCanopies();
  const open = useCanopyRoute();
  if (!data?.canopies.length) return null;
  return (
    <>
      <div className={`aw-nav-section relative mt-4 flex items-center justify-between pb-1 ${compact ? 'px-2' : 'px-5'}`}>
        <span className="text-[length:var(--fs-floor)] uppercase tracking-wider text-text-2">Canopies</span>
      </div>
      <div className={`cn-side ${compact ? 'px-1' : 'px-3'}`}>
        {data.canopies.map((c) => <Row key={c.id} c={c} selected={open === c.id && !settingsOpen} />)}
      </div>
    </>
  );
}
