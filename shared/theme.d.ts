export type ThemeMode = 'dark' | 'light';
export interface Theme {
  schema?: 1;
  name: string;
  author?: string;
  description?: string;
  dark: Record<string, string>;
  light: Record<string, string>;
  fonts?: { sans?: string; mono?: string };
  radius?: { s?: string; m?: string };
  mascot?: { vine?: string; leaf?: string; carl?: string; bird?: 'duck' | 'magpie' };
}
export const MODE_KEYS: readonly string[];
export const REQUIRED_MODE_KEYS: readonly string[];
export const MAX_THEME_BYTES: number;
export function validateTheme(obj: unknown): { ok: boolean; errors: string[]; theme: Theme | null };
export function themeVars(theme: Theme, mode: ThemeMode): Record<string, string>;
export function slugOf(name: string): string;
