import { useEffect, useState } from 'react';
import { Button, GlassOverlay, Segmented } from '../ui';
import { CanopyLogo } from './CanopyLogo';
import { canopiesChanged, putCanopy, resetCanopyChat, type CanopyDetail } from './api';

const EFFORTS = ['low', 'medium', 'high', 'xhigh', 'max'] as const;
const HEX = /^#[0-9a-fA-F]{6}$/;

/** Name, color, model and effort for one Canopy; saved to canopies.json by the server, with a backup first. */
export function CanopySettings({ detail, onClose }: { detail: CanopyDetail; onClose: () => void }) {
  const [name, setName] = useState(detail.name);
  const [color, setColor] = useState(detail.color ?? '');
  const [model, setModel] = useState(detail.model);
  const [effort, setEffort] = useState(detail.effort || 'high');
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true); setErr('');
    const r = await putCanopy(detail.id, { name, color, model, effort });
    setBusy(false);
    if (!r.ok) { setErr(r.error ?? 'Could not save'); return; }
    canopiesChanged(); onClose();
  };
  return (
    <GlassOverlay open onClose={onClose} label={`${detail.name} settings`} className="cn-dialog">
      <form className="cn-form" onSubmit={(e) => { e.preventDefault(); void save(); }}>
        <div className="cn-pane-head"><CanopyLogo color={HEX.test(color) ? color : null} size={24} /><h2 className="cn-title">{detail.name} settings</h2></div>
        <label className="cn-field"><span className="cn-meta">Name</span><input className="st-input" value={name} onChange={(e) => setName(e.target.value)} autoFocus /></label>
        <div className="cn-field"><span className="cn-meta">Color</span>
          <div className="cn-swatches">
            <input type="color" className="cn-picker" aria-label="Pick a color" value={HEX.test(color) ? color : ''} onChange={(e) => setColor(e.target.value)} />
            <input className="st-input cn-hex" value={color} placeholder="#rrggbb" aria-label="Color hex" onChange={(e) => setColor(e.target.value)} />
          </div>
        </div>
        <label className="cn-field"><span className="cn-meta">Model</span><input className="st-input" value={model} onChange={(e) => setModel(e.target.value)} /></label>
        <div className="cn-field"><span className="cn-meta">Effort</span><Segmented label="Effort" value={effort} onChange={setEffort} options={[...new Set([...EFFORTS, effort])].map((v) => ({ value: v, label: v }))} /></div>
        {err && <p role="alert" className="cn-error cn-error-in">{err}</p>}
        <div className="cn-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" type="submit" disabled={busy || !name.trim() || !HEX.test(color)}>Save</Button></div>
      </form>
    </GlassOverlay>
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
        <p className="cn-meta">The current conversation is archived, not deleted. Habit runs and memory stay as they are.</p>
        {err && <p role="alert" className="cn-error cn-error-in">{err}</p>}
        <div className="cn-actions"><Button onClick={onClose}>Cancel</Button><Button variant="primary" disabled={busy} onClick={go}>Reset chat</Button></div>
      </div>
    </GlassOverlay>
  );
}
