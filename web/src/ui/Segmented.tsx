import { useLayoutEffect, useRef, useState, type ComponentType, type KeyboardEvent } from 'react';

export interface SegmentedProps<T extends string> {
  value: T | null;
  options: { value: T; label: string; icon?: ComponentType<{ size?: number }>; iconOnly?: boolean }[];
  onChange: (v: T) => void;
  className?: string;
  label?: string;
}

export function Segmented<T extends string>({ value, options, onChange, className = '', label }: SegmentedProps<T>) {
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const ready = useRef(false);
  const [pill, setPill] = useState({ x: 0, w: 0 });
  const idx = value === null ? -1 : options.findIndex((o) => o.value === value);

  useLayoutEffect(() => {
    const b = idx >= 0 ? refs.current[idx] : null;
    if (b) setPill({ x: b.offsetLeft, w: b.offsetWidth });
    else setPill({ x: 0, w: 0 });
    ready.current = true;
  }, [idx, options]);

  const onKey = (e: KeyboardEvent) => {
    const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0;
    if (!d) return;
    e.preventDefault();
    const at = idx >= 0 ? idx : 0;
    const n = (at + d + options.length) % options.length;
    onChange(options[n].value);
    refs.current[n]?.focus();
  };

  return (
    <div role="radiogroup" aria-label={label} onKeyDown={onKey} className={`nk-seg${idx < 0 ? ' nk-seg-mixed' : ''} ${ready.current ? '' : 'is-static'} ${className}`}>
      <span className="nk-seg-pill" style={{ transform: `translateX(${pill.x}px)`, width: pill.w }} />
      {options.map(({ value: v, label, icon: Icon, iconOnly }, i) => (
        <button key={v} ref={(el) => { refs.current[i] = el; }} type="button" role="radio" aria-checked={v === value} aria-label={iconOnly ? label : undefined} title={iconOnly ? label : undefined} tabIndex={value === null ? (i === 0 ? 0 : -1) : (v === value ? 0 : -1)} className={`nk-seg-item ${v === value ? 'is-active' : ''}`} onClick={() => onChange(v)}>
          {Icon && <Icon size={14} />}{!iconOnly && label}
        </button>
      ))}
    </div>
  );
}
