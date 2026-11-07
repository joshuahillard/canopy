import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react';
import { Brain, Folder, SlidersHorizontal, Sprout, X, type LucideIcon } from 'lucide-react';
import { Button, GlassOverlay, IconButton, Segmented } from '../ui';
import { MODELS } from '../models';
import { Row } from '../settings/ui';
import { SWATCHES, useProjects } from '../projects/projects';
import { CanopyLogo } from './CanopyLogo';
import { MemoryList, RootsEditor } from './CanopyFiles';
import { canopiesChanged, putCanopy, resetCanopyChat, type CanopyDetail } from './api';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
/** A Canopy always runs on the Claude CLI, so only Claude models can be picked. */
const CLAUDE_MODELS = MODELS.filter((m) => m.engine === 'claude');
type Section = 'general' | 'roots' | 'memory';
const SECTIONS: { id: Section; label: string; icon: LucideIcon }[] = [{ id: 'general', label: 'General', icon: SlidersHorizontal }, { id: 'roots', label: 'Roots', icon: Sprout }, { id: 'memory', label: 'Rings', icon: Brain }];

/** "hsl(211 92% 62%)" as #rrggbb, because canopies.json stores hex. */
export function hslToHex(hsl: string): string {
  const [h, s, l] = (hsl.match(/[\d.]+/g) ?? ['0', '0', '0']).map(Number);
  const a = (s / 100) * Math.min(l / 100, 1 - l / 100);
  const f = (n: number) => { const k = (n + h / 30) % 12; return Math.round(255 * (l / 100 - a * Math.max(-1, Math.min(k - 3, 9 - k, 1)))).toString(16).padStart(2, '0'); };
  return `#${f(0)}${f(8)}${f(4)}`;
}
const PALETTE = SWATCHES.map((s) => ({ ...s, value: hslToHex(s.hex) }));

const Group = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="st-group"><div className="st-group-label">{label}</div><div className="pv-card cn-card">{children}</div></div>
);

/** One large dialog for a Canopy: General (look, name, model, projects, chat), Roots and Rings. Each change saves as it is made. */
export function CanopySettings({ detail, onClose }: { detail: CanopyDetail; onClose: () => void }) {
  const [section, setSection] = useState<Section>('general');
  const tabs = useRef<Partial<Record<Section, HTMLButtonElement | null>>>({});
  const onKey = (e: KeyboardEvent) => {
    const at = SECTIONS.findIndex((s) => s.id === section);
    const to = e.key === 'Home' ? 0 : e.key === 'End' ? SECTIONS.length - 1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? (at + 1) % SECTIONS.length : e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? (at + SECTIONS.length - 1) % SECTIONS.length : -1;
    if (to < 0) return;
    e.preventDefault();
    setSection(SECTIONS[to].id);
    tabs.current[SECTIONS[to].id]?.focus();
  };
  return (
    <GlassOverlay open onClose={onClose} labelledBy="cn-st-title" className="st-shell">
      <div className="st-rail">
        <h2 id="cn-st-title" className="cn-rail-title cn-title"><CanopyLogo id={detail.id} color={detail.color} size={24} /><span className="truncate">{detail.name}</span></h2>
        <div role="tablist" aria-orientation="vertical" aria-label="Canopy settings" onKeyDown={onKey}>
          <div className="st-group" role="presentation">
            <div className="st-group-label" role="presentation">Settings</div>
            {SECTIONS.map(({ id, label, icon: Icon }) => (
              <button key={id} ref={(el) => { tabs.current[id] = el; }} type="button" role="tab" id={`cn-st-tab-${id}`} aria-selected={section === id} aria-controls="cn-st-panel" tabIndex={section === id ? 0 : -1} className="st-tab" onClick={() => setSection(id)}>
                <Icon size={16} />{label}
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="st-body cn-set-body" role="tabpanel" id="cn-st-panel" aria-labelledby={`cn-st-tab-${section}`}>
        <div className="cn-pane-head"><h3 className="cn-title grow">{SECTIONS.find((s) => s.id === section)?.label}</h3><IconButton icon={X} label="Close settings" onClick={onClose} /></div>
        {section === 'general' && <General detail={detail} />}
        {section === 'roots' && <RootsEditor id={detail.id} />}
        {section === 'memory' && <MemoryList id={detail.id} />}
      </div>
    </GlassOverlay>
  );
}

function General({ detail }: { detail: CanopyDetail }) {
  const { projects } = useProjects();
  const [name, setName] = useState(detail.name);
  const [model, setModel] = useState(detail.model);
  const [effort, setEffort] = useState(detail.effort || 'high');
  const [color, setColor] = useState(detail.color);
  const [picked, setPicked] = useState(detail.projects ?? []);
  // A fresh detail (after a save, or a change made elsewhere) updates the fields without remounting the dialog.
  useEffect(() => setName(detail.name), [detail.name]);
  useEffect(() => setModel(detail.model), [detail.model]);
  useEffect(() => setEffort(detail.effort || 'high'), [detail.effort]);
  useEffect(() => setColor(detail.color), [detail.color]);
  const projectsKey = (detail.projects ?? []).join(',');
  useEffect(() => setPicked(detail.projects ?? []), [projectsKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const [msg, setMsg] = useState('');
  const [confirm, setConfirm] = useState(false);
  const save = async (patch: Parameters<typeof putCanopy>[1]) => {
    const r = await putCanopy(detail.id, patch);
    setMsg(r.ok ? 'Saved' : r.error ?? 'Could not save');
    if (r.ok) canopiesChanged();
    return r.ok;
  };
  const known = projects.filter((p) => !p.archived);
  const toggle = (id: string) => { const next = picked.includes(id) ? picked.filter((x) => x !== id) : [...picked, id]; setPicked(next); void save({ projects: next }); };
  return (
    <>
      <Group label="Look">
        <Row label="Logo and color" hint="Shown in the sidebar and on this Canopy's page.">
          <div className="cn-look">
            <CanopyLogo id={detail.id} color={color} size={32} />
            <div className="cn-swatches" role="radiogroup" aria-label="Color">
              {PALETTE.map((s) => <button key={s.id} type="button" role="radio" aria-checked={color?.toLowerCase() === s.value} aria-label={s.label} title={s.label} className="st-swatch" style={{ background: s.hex }} onClick={() => { setColor(s.value); void save({ color: s.value }); }} />)}
            </div>
          </div>
        </Row>
        <Row label="Name"><input className="st-input cn-name" value={name} aria-label="Name" onChange={(e) => setName(e.target.value)} onBlur={() => { if (name.trim() && name.trim() !== detail.name) void save({ name: name.trim() }); }} onKeyDown={(e) => { if (e.key === 'Enter') e.currentTarget.blur(); }} /></Row>
      </Group>
      <Group label="Work">
        <Row label="Model" hint="Chat messages and season runs start with this model."><select className="st-input" aria-label="Model" value={model} onChange={(e) => { setModel(e.target.value); void save({ model: e.target.value }); }}>
          {!CLAUDE_MODELS.some((m) => m.id === model) && <option value={model} disabled>{model || 'Default'}</option>}
          {CLAUDE_MODELS.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
        </select></Row>
        <Row label="Effort" hint="How hard it thinks before answering."><Segmented label="Effort" value={effort} onChange={(v) => { setEffort(v); void save({ effort: v }); }} options={[...new Set([...EFFORTS, effort])].map((v) => ({ value: v, label: v }))} /></Row>
        <Row label="Projects it works in" hint="Pick from the projects Canopy knows. Saved with this Canopy.">
          <div className="cn-pick">
            {known.length === 0 && <span className="cn-meta">No projects yet.</span>}
            {known.map((p) => <button key={p.id} type="button" aria-pressed={picked.includes(p.id)} className="cn-pick-item" onClick={() => toggle(p.id)}><Folder size={16} />{p.name}</button>)}
          </div>
        </Row>
      </Group>
      <Group label="Conversation">
        {confirm
          ? <Row label={`Start a fresh chat with ${detail.name}?`} hint="The current conversation is archived, not deleted. Season runs and rings stay as they are.">
              <div className="cn-actions"><Button onClick={() => setConfirm(false)}>Cancel</Button><Button variant="primary" onClick={async () => { const r = await resetCanopyChat(detail.id); setConfirm(false); setMsg(r.ok ? 'Chat reset. The old one is archived.' : r.error ?? 'Could not reset'); if (r.ok) canopiesChanged(); }}>Reset chat</Button></div>
            </Row>
          : <Row label="Reset chat" hint="Archives the current conversation and starts an empty one."><Button onClick={() => setConfirm(true)}>Reset chat…</Button></Row>}
      </Group>
      <p className="cn-meta cn-saved" role="status">{msg}</p>
    </>
  );
}

/** Reset needs a yes: the chat restarts empty, the old one stays archived, habit runs are untouched. */
export function ConfirmReset({ detail, onClose, onDone }: { detail: CanopyDetail; onClose: () => void; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => setErr(''), [detail.id]);
  const go = async () => {
    setBusy(true);
    const r = await resetCanopyChat(detail.id);
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not reset'); return; }
    canopiesChanged(); onDone();
  };
  return (
    <GlassOverlay open onClose={onClose} label={`Reset ${detail.name} chat`} className="cn-dialog">
      <div className="cn-form">
        <h2 className="cn-title">Start a fresh chat with {detail.name}?</h2>
        <p className="cn-meta">The current conversation is archived, not deleted. Season runs and rings stay as they are.</p>
        {err && <p role="alert" className="cn-error cn-error-in">{err}</p>}
        <div className="cn-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={go}>Reset chat</Button></div>
      </div>
    </GlassOverlay>
  );
}
