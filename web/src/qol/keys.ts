export type DigitKeyEvent = Pick<KeyboardEvent, 'code' | 'shiftKey' | 'ctrlKey' | 'metaKey' | 'altKey'> & { getModifierState?: (k: string) => boolean };

/** Which tab a digit shortcut picks: 1 to 9, or null when the key is not one. Mac uses Cmd only; elsewhere Ctrl or Alt, and Alt never fires in a text box. */
export function digitTabNumber(e: DigitKeyEvent, mac: boolean, editable: boolean): number | null {
  if (!/^Digit[1-9]$/.test(e.code) || e.shiftKey) return null;
  if (e.getModifierState?.('AltGraph') || (e.ctrlKey && e.altKey)) return null;
  const ok = mac ? e.metaKey && !e.altKey : e.ctrlKey || e.metaKey || (e.altKey && !editable);
  return ok ? Number(e.code.slice(5)) : null;
}

/** The canopy:open-chat event carries a key, or an object with a key and a justCreated flag. */
export function parseOpenChat(d: string | { key?: string; justCreated?: boolean } | undefined): { key?: string; justCreated: boolean } {
  return typeof d === 'string' ? { key: d, justCreated: false } : { key: d?.key, justCreated: !!d?.justCreated };
}

/** Ask before a model or account switch stops the running chat. */
export function confirmHandOff(busy: boolean, ask: (msg: string) => boolean): boolean {
  return ask(busy ? 'Switching stops this chat, which is working right now, and continues in a new chat. Continue?' : 'Switching stops this chat and continues in a new chat. Continue?');
}
