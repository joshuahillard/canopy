import type { Session } from '../shared';

const yaml = (s: string) => JSON.stringify(s);
const day = (iso: string | null | undefined) => (iso ?? new Date().toISOString()).slice(0, 10);

/** Vault-relative default note path: "<notesFolder>/<YYYY-MM-DD> <title>.md" with filename-unsafe characters removed. */
export function defaultNotePath(notesFolder: string, title: string, date: string): string {
  const name = `${day(date)} ${title}`.replace(/[\\/:*?"<>|#^[\]\n\r\t]/g, '').replace(/\s+/g, ' ').trim().slice(0, 120) || day(date);
  const folder = notesFolder.replace(/\\/g, '/').replace(/^\/+|\/+$/g, '');
  return folder ? `${folder}/${name}.md` : `${name}.md`;
}

/** Markdown note for a chat: frontmatter, back link, first ask, last reply, dispatched agents, totals. */
export function chatNote(session: Session | null, key: string, title: string, origin: string): string {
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
  const ask = s?.trail.find((t) => t.kind === 'ask')?.text ?? s?.ask;
  if (ask) lines.push('', '## Ask', '', ask.trim());
  if (s?.last_message) lines.push('', '## Last reply', '', s.last_message.trim());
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
