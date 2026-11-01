import { useState } from 'react';
import { Button } from '../ui';
import { BROWSER_TAB_NOTE, DEFAULT_BINDINGS, eventToKeys, formatKeys, resolveBindings, type ActionId } from '../shortcuts';
import type { AppSettings } from '../Settings';
import { Hint, Row } from './ui';

export function ShortcutsSection({ settings, onChange }: { settings: AppSettings; onChange: (p: Partial<AppSettings>) => void }) {
  const [rec, setRec] = useState<ActionId | null>(null);
  const keys = resolveBindings(settings.bindings);
  const set = (id: ActionId, v: string | undefined) => {
    const next = { ...settings.bindings };
    if (v === undefined) delete next[id]; else next[id] = v;
    onChange({ bindings: next });
  };
  return (
    <>
      <Hint>Choose Change, then press the new keys. Escape cancels.</Hint>
      {DEFAULT_BINDINGS.map((b) => (
        <Row key={b.id} label={b.label} hint={b.browserEats ? BROWSER_TAB_NOTE : undefined}>
          <span className="flex items-center gap-2">
            {rec === b.id ? (
              <input
                autoFocus
                readOnly
                aria-label={`Press keys for ${b.label}`}
                className="st-input"
                style={{ width: 150 }}
                value="Press keys..."
                onBlur={() => setRec(null)}
                onKeyDown={(e) => {
                  e.preventDefault(); e.stopPropagation();
                  if (e.key === 'Escape') { setRec(null); return; }
                  const k = eventToKeys(e.nativeEvent);
                  if (k) { set(b.id, k); setRec(null); }
                }}
              />
            ) : (
              <>
                <kbd className="nk-kbd">{formatKeys(keys[b.id])}</kbd>
                <Button variant="ghost" onClick={() => setRec(b.id)}>Change</Button>
                {settings.bindings[b.id] && <Button variant="ghost" onClick={() => set(b.id, undefined)}>Reset</Button>}
              </>
            )}
          </span>
        </Row>
      ))}
    </>
  );
}
