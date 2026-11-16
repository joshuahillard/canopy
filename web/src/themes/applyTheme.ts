// @ts-expect-error the .mjs contract has no web declaration; its types live in shared/theme.d.ts
import * as impl from '../../../shared/theme.mjs';
import { useSyncExternalStore } from 'react';
import type { Theme, ThemeMode } from '../../../shared/theme';

export type StoredTheme = { id: string; name: string; bird?: string; pack?: boolean; only?: boolean; rev?: number; vars: Record<ThemeMode, Record<string, string>> };

const KEY = 'canopy.theme';
const SAFE = /^[#\w(),.%" /-]+$/;
const themeVars = impl.themeVars as (t: Theme, m: ThemeMode) => Record<string, string>;
// Starts with what the index.html first-paint script set, so the first clear removes those too.
let applied: string[] = Object.keys({ ...readStored()?.vars?.dark, ...readStored()?.vars?.light });

export const isSafeValue = (v: unknown): v is string => typeof v === 'string' && SAFE.test(v) && !/url\s*\(|expression\s*\(/i.test(v);

/** The CSS variable map for a preview wrapper's style. */
export function previewVars(theme: Theme, mode: ThemeMode): Record<string, string> {
  return Object.fromEntries(Object.entries(themeVars(theme, mode)).filter(([k, v]) => k.startsWith('--') && isSafeValue(v)));
}

function readStored(): StoredTheme | null {
  try {
    const t = JSON.parse(localStorage.getItem(KEY) || 'null');
    return t && typeof t === 'object' && t.vars && typeof t.vars === 'object' ? t : null;
  } catch { return null; }
}

/** Removes the theme vars set last time. applyAppearance calls this before it sets the accent, then applyCustomTheme after. */
export function clearCustomTheme(el: HTMLElement = document.documentElement): void {
  for (const k of applied) el.style.removeProperty(k);
  applied = [];
}

/** The active pack as "id:rev", or null. The rev changes on every apply, so a reinstalled pack reloads. */
const packKey = (): string | null => { const t = readStored(); return t?.pack && /^[a-z0-9-]{1,40}$/.test(t.id) ? `${t.id}:${t.rev ?? 0}` : null; };
/** The URL of a file in the active pack. */
export const packHref = (key: string, name: string): string => { const [id, rev] = key.split(':'); return `/theme/${id}/${name}?v=${rev}`; };

/** Loads the theme pack's stylesheet (art, motion, token overrides) only while the pack is the picked theme. */
export function syncPackCss(): void {
  const link = document.getElementById('theme-pack') as HTMLLinkElement | null;
  const key = packKey();
  if (!key) { link?.remove(); return; }
  const href = packHref(key, 'theme.css');
  if (!link) document.head.append(Object.assign(document.createElement('link'), { id: 'theme-pack', rel: 'stylesheet', href }));
  else if (link.getAttribute('href') !== href) link.setAttribute('href', href);
}

const darkTextFloor = '#e0e0e0';

function textLuminance(hex: string): number | null {
  const m = /^#([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const n = parseInt(m[1], 16);
  const r = ((n >> 16) & 255) / 255;
  const g = ((n >> 8) & 255) / 255;
  const b = (n & 255) / 255;
  const lin = (c: number) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function applyCustomTheme(mode: ThemeMode, el: HTMLElement = document.documentElement): void {
  syncPackCss();
  const vars = readStored()?.vars?.[mode];
  if (!vars || typeof vars !== 'object') return;
  for (const [k, v] of Object.entries(vars)) {
    if (!/^--[\w-]+$/.test(k) || !isSafeValue(v)) continue;
    el.style.setProperty(k, v);
    applied.push(k);
  }
  if (mode === 'dark') {
    const text = vars.text ?? el.style.getPropertyValue('--text');
    const lum = typeof text === 'string' ? textLuminance(text) : null;
    const floor = textLuminance(darkTextFloor);
    if (lum !== null && floor !== null && lum < floor) {
      el.style.setProperty('--text-primary', darkTextFloor);
      applied.push('--text-primary');
    }
  }
}

export function setActiveTheme(theme: { id: string; theme: Theme; pack?: boolean; only?: boolean } | null): void {
  try {
    if (!theme) localStorage.removeItem(KEY);
    else {
      const stored: StoredTheme = { id: theme.id, name: theme.theme.name, bird: theme.theme.mascot?.bird, pack: theme.pack === true, only: theme.only === true, rev: Date.now(), vars: { dark: previewVars(theme.theme, 'dark'), light: previewVars(theme.theme, 'light') } };
      localStorage.setItem(KEY, JSON.stringify(stored));
    }
  } catch { /* storage blocked */ }
  dispatchEvent(new Event(KEY));
}

const onThemeChange = (fn: () => void) => { addEventListener(KEY, fn); return () => removeEventListener(KEY, fn); };
/** The bird the active theme draws Carl as: duck, magpie, or pack for the theme pack's mascot.svg. */
export const useBird = (): string => useSyncExternalStore(onThemeChange, () => (readStored()?.pack ? 'pack' : readStored()?.bird ?? 'duck'));

/** "id:rev" of the active theme's pack, or null when the picked theme has none. */
export const usePackKey = (): string | null => useSyncExternalStore(onThemeChange, packKey);

export const activeTheme = (): { id: string; name: string; only?: boolean } | null => {
  const t = readStored();
  return t ? { id: t.id, name: t.name, only: t.only } : null;
};
/** The picked theme's id, kept current when the launch check or Settings changes it. */
export const useActiveThemeId = (): string | null => useSyncExternalStore(onThemeChange, () => readStored()?.id ?? null);

/** The theme renamed "Name 2", "Name 3" and so on until its id is free, the way install keeps both. */
export function keepBoth(theme: Theme, base: string, taken: string[]): { id: string; theme: Theme } {
  for (let n = 2; ; n++) {
    const id = `${base.slice(0, 39 - String(n).length).replace(/-+$/, '')}-${n}`;
    if (!taken.includes(id)) return { id, theme: { ...theme, name: `${theme.name.slice(0, 79 - String(n).length).trimEnd()} ${n}` } };
  }
}
