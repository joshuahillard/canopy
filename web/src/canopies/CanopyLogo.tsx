import { useCanopies } from './api';

/** The Canopy mark (paths from CanopyMark.tsx) in a Canopy's own color: darker leaves, the color on the bud, lighter stem.
 *  data-pick is the Canopy's place in the list, 0-7, so a theme can give each Canopy its own art. */
export function CanopyLogo({ color, size = 28, id }: { color: string | null; size?: number; id?: string }) {
  const [list] = useCanopies();
  const i = list?.canopies.findIndex((c) => c.id === id) ?? -1;
  const pick = i < 0 ? undefined : i % 8;
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="cn-logo" data-pick={pick} style={{ ['--c' as string]: color ?? 'var(--accent-text)' }} aria-hidden="true" focusable="false">
      <path className="cn-logo-leaf" d="M2.5 7.5C8.5 7 12 10.5 12 16.5C6 17 2.5 13.5 2.5 7.5Z" />
      <path className="cn-logo-leaf" d="M21.5 7.5C15.5 7 12 10.5 12 16.5C18 17 21.5 13.5 21.5 7.5Z" />
      <path className="cn-logo-bud" d="M12 1.5C16.2 5.5 16.2 11.5 12 16.5C7.8 11.5 7.8 5.5 12 1.5Z" />
      <rect className="cn-logo-stem" x="10.4" y="14.5" width="3.2" height="8" rx="1.2" />
    </svg>
  );
}
