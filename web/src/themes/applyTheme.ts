// @ts-expect-error the .mjs contract has no web declaration; its types live in shared/theme.d.ts
import * as impl from '../../../shared/theme.mjs';
import { useSyncExternalStore } from 'react';
import type { Theme, ThemeMode } from '../../../shared/theme';

export type StoredTheme = { id: string; name: string; bird?: string; vars: Record<ThemeMode, Record<string, string>> };

const KEY = 'canopy.theme';
const SAFE = /^[#\w(),.%" /-]+$/;
const themeVars = impl.themeVars as (t: Theme, m: ThemeMode) => Record<string, string>;
// Starts with what the index.html first-paint script set, so the first clear removes those too.
let applied: string[] = Object.keys({ ...readStored()?.vars?.dark, ...readStored()?.vars?.light });

export const isSafeValue = (v: unknown): v is string => typeof v === 'string' && SAFE.test(v) && !/url|expression/i.test(v);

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

export function applyCustomTheme(mode: ThemeMode, el: HTMLElement = document.documentElement): void {
  const vars = readStored()?.vars?.[mode];
  if (!vars || typeof vars !== 'object') return;
  for (const [k, v] of Object.entries(vars)) {
    if (!/^--[\w-]+$/.test(k) || !isSafeValue(v)) continue;
    el.style.setProperty(k, v);
    applied.push(k);
  }
}

export function setActiveTheme(theme: { id: string; theme: Theme } | null): void {
  try {
    if (!theme) localStorage.removeItem(KEY);
    else {
      const stored: StoredTheme = { id: theme.id, name: theme.theme.name, bird: theme.theme.mascot?.bird, vars: { dark: previewVars(theme.theme, 'dark'), light: previewVars(theme.theme, 'light') } };
      localStorage.setItem(KEY, JSON.stringify(stored));
    }
  } catch { /* storage blocked */ }
  dispatchEvent(new Event(KEY));
}

const onThemeChange = (fn: () => void) => { addEventListener(KEY, fn); return () => removeEventListener(KEY, fn); };
/** The bird the active theme draws Carl as. */
export const useBird = (): string => useSyncExternalStore(onThemeChange, () => readStored()?.bird ?? 'duck');

export const activeTheme = (): { id: string; name: string } | null => {
  const t = readStored();
  return t ? { id: t.id, name: t.name } : null;
};

/** The theme renamed "Name 2", "Name 3" and so on until its id is free, the way install keeps both. */
export function keepBoth(theme: Theme, base: string, taken: string[]): { id: string; theme: Theme } {
  for (let n = 2; ; n++) {
    const id = `${base.slice(0, 39 - String(n).length).replace(/-+$/, '')}-${n}`;
    if (!taken.includes(id)) return { id, theme: { ...theme, name: `${theme.name.slice(0, 79 - String(n).length).trimEnd()} ${n}` } };
  }
}
