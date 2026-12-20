import { createSession, liveKey } from '../api';
import { readSettings } from '../Settings';
import { newChatChoices } from '../NewSession';

/** Starts a chat in cwd with the user's default model and mode, then opens it. */
export async function startChat(cwd: string, prompt: string): Promise<void> {
  const c = newChatChoices((k) => localStorage.getItem(k) ?? '', readSettings().sessions);
  const { id } = await createSession({ cwd, model: c.model, mode: c.mode, prompt });
  window.dispatchEvent(new CustomEvent('canopy:open-chat', { detail: { key: liveKey(id), justCreated: true } }));
}
