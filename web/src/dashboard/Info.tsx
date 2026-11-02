import { useId, useState } from 'react';

/** A small "i" button. The explanation shows on hover and keyboard focus, and stays linked through aria-describedby. */
export function Info({ text, label = 'More about this' }: { text: string; label?: string }) {
  const id = useId();
  const [pos, setPos] = useState<{ x: number; y: number } | null>(null);
  const show = (el: HTMLElement) => {
    const r = el.getBoundingClientRect();
    setPos({ x: Math.max(148, Math.min(r.left + r.width / 2, window.innerWidth - 148)), y: r.bottom + 8 });
  };
  return (
    <span className="dg-info" onMouseLeave={() => setPos(null)}>
      <button type="button" className="dg-info-btn" aria-label={label} aria-describedby={id}
        onMouseEnter={(e) => show(e.currentTarget)} onFocus={(e) => show(e.currentTarget)} onBlur={() => setPos(null)}
        onKeyDown={(e) => { if (e.key === 'Escape') setPos(null); }}>i</button>
      <span id={id} role="tooltip" className="dg-info-tip" hidden={!pos}
        style={pos ? { left: pos.x, top: pos.y } : undefined}>{text}</span>
    </span>
  );
}
