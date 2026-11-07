import { useCallback, useEffect, useState } from 'react';
import { ChevronRight } from 'lucide-react';
import { PageHeader } from '../ui';
import { KIND_LABEL, KINDS, useBreeze, type Entry } from './api';
import { LAYOUT } from './route';
import { CopyAll, DeleteButton, ItemRow, KIND_ICON, meta, phaseText, RecordButton, SetupNotice, SortState, useRecorder, when } from './parts';


export function BreezePage() {
  const b = useBreeze();
  const [picked, setPicked] = useState<string | null>(null);
  const onDone = useCallback((e: Entry) => setPicked(e.id), []);
  const rec = useRecorder(b.status?.os, b.upload, onDone);
  // The Windows mic switch may change while Canopy is in the background.
  useEffect(() => { const f = () => void b.reload(); window.addEventListener('focus', f); return () => window.removeEventListener('focus', f); }, [b.reload]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.code !== 'Space' || e.repeat || (e.target as HTMLElement)?.closest('input, textarea, button, [contenteditable="true"]')) return;
      e.preventDefault();
      void rec.toggle();
    };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [rec]);

  const s = b.status;
  const ready = !!s && s.engine.ready && s.model.ready;
  const blocked = s?.mic === 'blocked';
  const notice = s && <SetupNotice status={s} onDownload={() => void b.download()} onMicSettings={() => void b.micSettings()} />;
  const errors = [b.error, rec.micError].filter(Boolean);
  const alerts = errors.length > 0 && <div className="bz-alerts">{errors.map((e) => <p key={e} role="alert" className="bz-alert">{e}</p>)}</div>;
  const entries = s?.entries ?? [];
  const control = { rec, disabled: !ready || blocked };

  return (
    <div className="bz-page relative flex min-h-0 min-w-0 flex-1 text-text">
      <div className="dg-field-pin !absolute inset-x-0 top-0" aria-hidden><div className="dg-field" /></div>
      {LAYOUT === 'stream'
        ? <Stream entries={entries} notice={notice} alerts={alerts} control={control} b={b} loading={!s} />
        : <Studio entries={entries} notice={notice} alerts={alerts} control={control} b={b} loading={!s} picked={picked} onPick={setPicked} />}
    </div>
  );
}

type Rec = ReturnType<typeof useRecorder>;
type B = ReturnType<typeof useBreeze>;
interface ViewProps { entries: Entry[]; notice: React.ReactNode; alerts: React.ReactNode; control: { rec: Rec; disabled: boolean }; b: B; loading: boolean }

function RecordBar({ control, hint }: { control: ViewProps['control']; hint?: string }) {
  const { rec, disabled } = control;
  return (
    <div className="bz-recbar">
      <RecordButton phase={rec.phase} level={rec.level} disabled={disabled} onClick={() => void rec.toggle()} />
      <div className="min-w-0">
        <p className="bz-recbar-state" aria-live="polite">{phaseText(rec.phase, rec.elapsed)}</p>
        <p className="bz-recbar-hint">{hint ?? 'Space starts and stops. Breeze sorts what you said into to-dos, ideas, notes and questions.'}</p>
      </div>
      {rec.phase === 'recording' && <Meter level={rec.level} />}
    </div>
  );
}

/** A short rolling level trace while recording. */
function Meter({ level }: { level: number }) {
  const [trail, setTrail] = useState<number[]>(() => Array(32).fill(0));
  useEffect(() => { setTrail((t) => [...t.slice(1), level]); }, [level]);
  return <div className="bz-meter" aria-hidden>{trail.map((v, i) => <span key={i} style={{ transform: `scaleY(${Math.max(0.08, v)})` }} />)}</div>;
}

function Grouped({ entry }: { entry: Entry }) {
  const items = entry.items ?? [];
  return (
    <div className="bz-groups">
      {KINDS.filter((k) => items.some((i) => i.kind === k)).map((k) => {
        const Icon = KIND_ICON[k];
        const list = items.filter((i) => i.kind === k);
        return (
          <section key={k} className={`bz-group bz-kind-${k}`}>
            <h3 className="bz-group-title"><Icon size={16} /> {KIND_LABEL[k]}s <span className="bz-count">{list.length}</span></h3>
            <ul className="bz-items">{list.map((i, n) => <ItemRow key={n} item={i} />)}</ul>
          </section>
        );
      })}
    </div>
  );
}

function Transcript({ entry, open }: { entry: Entry; open?: boolean }) {
  return (
    <details className="bz-transcript" open={open}>
      <summary><ChevronRight size={14} className="bz-chev" /> Transcript</summary>
      <p>{entry.transcript || 'No speech was heard.'}</p>
    </details>
  );
}

/** Variant A: recordings on the left, the open recording's items grouped by kind on the right. */
function Studio({ entries, notice, alerts, control, b, loading, picked, onPick }: ViewProps & { picked: string | null; onPick: (id: string) => void }) {
  const open = entries.find((e) => e.id === picked) ?? entries[0];
  return (
    <div className="bz-studio">
      <aside className="bz-rail glass" aria-label="Recordings">
        <div className="bz-rail-head">
          <h1 className="bz-title">Breeze</h1>
          <RecordBar control={control} hint="Space starts and stops." />
        </div>
        <ul className="bz-rail-list">
          {entries.map((e) => (
            <li key={e.id}>
              <button type="button" className={`bz-rail-row${e.id === open?.id ? ' is-active' : ''}`} aria-current={e.id === open?.id ? 'true' : undefined} onClick={() => onPick(e.id)}>
                <span className="bz-rail-when">{when(e.at)}</span>
                <span className="bz-rail-line">{(e.items?.[0]?.text ?? e.transcript) || 'No speech'}</span>
                <span className="bz-rail-kinds">{e.items === null ? 'Sorting' : `${e.items.length} items`}</span>
              </button>
            </li>
          ))}
          {!loading && !entries.length && <li className="bz-empty-rail">Recordings show here.</li>}
        </ul>
      </aside>
      <main className="bz-main glass">
        {notice}
        {alerts}
        {open ? (
          <article className="bz-open">
            <header className="bz-open-head">
              <div className="min-w-0">
                <h2 className="bz-open-title">{when(open.at)}</h2>
                <p className="bz-meta">{meta(open)}</p>
              </div>
              <span className="flex gap-1"><CopyAll entry={open} /><DeleteButton onDelete={() => void b.remove(open.id)} /></span>
            </header>
            <SortState entry={open} onRetry={() => void b.resort(open.id)} />
            <Grouped entry={open} />
            <Transcript entry={open} />
          </article>
        ) : !loading && <Empty />}
      </main>
    </div>
  );
}

/** Variant B: one column, the record bar on top and a feed of recordings under it. */
function Stream({ entries, notice, alerts, control, b, loading }: ViewProps) {
  return (
    <div className="bz-stream">
      <PageHeader title="Breeze" subtitle="Talk it out. Breeze writes it down on this computer and sorts it." />
      <div className="bz-stream-bar glass"><RecordBar control={control} /></div>
      {notice}
      {alerts}
      {entries.map((e) => (
        <article key={e.id} className="bz-card glass">
          <header className="bz-open-head">
            <div className="min-w-0">
              <h2 className="bz-open-title">{when(e.at)}</h2>
              <p className="bz-meta">{meta(e)}</p>
            </div>
            <span className="flex gap-1"><CopyAll entry={e} /><DeleteButton onDelete={() => void b.remove(e.id)} /></span>
          </header>
          <SortState entry={e} onRetry={() => void b.resort(e.id)} />
          {e.items && e.items.length > 0 && <ul className="bz-items bz-items-flat">{e.items.map((i, n) => <ItemRow key={n} item={i} />)}</ul>}
          <Transcript entry={e} />
        </article>
      ))}
      {!loading && !entries.length && <Empty />}
    </div>
  );
}

function Empty() {
  return (
    <div className="bz-empty">
      <p className="bz-empty-title">Nothing recorded yet</p>
      <p className="bz-empty-body">Press the mic or Space and talk through what is on your mind. Stop when you are done. The text and the sorted items show here.</p>
    </div>
  );
}
