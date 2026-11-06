import type { Session } from '../shared';

const yaml = (s: string) => JSON.stringify(s);
/** The local calendar day, so a chat from the evening is not dated tomorrow. */
const day = (iso: string | null | undefined) => {
  const d = iso ? new Date(iso) : new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

/** Vault-relative default note path: "<notesFolder>/<YYYY-MM-DD> <title>.md" with filename-unsafe characters removed. */
export function defaultNotePath(notesFolder: string, title: string, date: string): string {
  const name = `${day(date)} ${title}`.replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || day(date);
  const folder = notesFolder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return folder ? `${folder}/${name}.md` : `${name}.md`;
}

/**
 * Markdown note for a chat: frontmatter, back link, first ask, last reply, dispatched agents, totals. A chat with no hook
 * session (a hosted Codex or Cursor chat) takes its ask and reply from the messages it shows.
 */
export function chatNote(session: Session | null, key: string, title: string, origin: string, messages: { mine: boolean; text: string }[] = []): string {
  const s = session;
  const lines = [
    '---',
    `title: ${yaml(title)}`,
    `aliases: [${yaml(title)}]`,
    `canopy-chat: ${yaml(key)}`,
    `session-id: ${yaml(s?.session_id ?? '')}`,
    `host: ${yaml(s?.host ?? '')}`,
    `model: ${yaml(s?.model ?? '')}`,
    `cwd: ${yaml(s?.cwd ?? '')}`,
    `date: ${day(s?.started)}`,
    '---',
    '',
    `[Open in Canopy](${origin.replace(/\/+$/, '')}/?chat=${encodeURIComponent(key)})`,
  ];
  const ask = s ? s.trail.find((t) => t.kind === 'ask')?.text ?? s.ask : messages.find((m) => m.mine)?.text;
  if (ask) lines.push('', '## Ask', '', ask.trim());
  const reply = s ? s.last_message : [...messages].reverse().find((m) => !m.mine)?.text;
  if (reply) lines.push('', '## Last reply', '', reply.trim());
  const agents = Object.values(s?.subagents ?? {});
  if (agents.length) {
    lines.push('', '## Agents', '');
    for (const a of agents) {
      const what = (a.reason ?? a.description ?? 'Agent').replace(/\s+/g, ' ').trim();
      lines.push(`- ${what} (${[a.agent_type ?? 'agent', a.model, a.status].filter(Boolean).join(', ')})`);
    }
  }
  if (s) {
    const t = s.tokens;
    const total = t.input + t.output + t.cacheRead + t.cacheWrite + t.cacheWrite1h;
    lines.push('', `Tokens: ${total.toLocaleString('en-US')}. Tools: ${s.tool_count}.`);
  }
  return lines.join('\n') + '\n';
}
