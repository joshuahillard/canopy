/** Turn a chat's rows into markdown for a file, and into a short summary a teammate can read in a minute. */

type Step = { name: string; input: unknown; output: string | null; isError?: boolean };
export type ExportRow =
  | { kind: 'message'; key: string; ts?: string; text: string; mine: boolean; streaming?: boolean }
  | { kind: 'continuation'; key: string }
  | { kind: 'tools'; key: string; steps: Step[] }
  | { kind: 'dispatch'; key: string; agentType: string; task: string; reason: string }
  | { kind: 'error'; key: string; text: string };

export interface ExportMeta {
  title: string; host: string; cwd?: string | null; branch?: string | null; model?: string | null;
  started?: string | null; updated?: string | null; tokens?: number; cost?: number | null; estimated?: boolean; status?: string;
  /** Earlier messages were not loaded when this was exported. */
  partial?: boolean;
}

const field = (input: unknown, ...names: string[]) => {
  const r = input && typeof input === 'object' ? input as Record<string, unknown> : {};
  for (const n of names) if (typeof r[n] === 'string' && r[n]) return r[n] as string;
  return '';
};
const base = (p: string) => p.split(/[\\/]/).filter(Boolean).pop() ?? p;
const when = (iso?: string | null) => {
  const d = iso ? new Date(iso) : null;
  return d && !Number.isNaN(d.getTime()) ? d.toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '';
};
const money = (m: ExportMeta) => (m.cost == null ? '' : `${m.estimated ? 'about ' : ''}$${m.cost.toFixed(2)}`);
const tokens = (n?: number) => (n === undefined ? '' : n >= 1e6 ? `${(n / 1e6).toFixed(1)}M tokens` : n >= 1e3 ? `${Math.round(n / 1e3)}k tokens` : `${n} tokens`);

/** Inline code that survives backticks in `s` (CommonMark). */
const code = (s: string) => {
  const fence = '`'.repeat(Math.max(0, ...(s.match(/`+/g) ?? []).map((r) => r.length)) + 1);
  return /^`|`$/.test(s) ? `${fence} ${s} ${fence}` : `${fence}${s}${fence}`;
};

function stepLine(s: Step): string {
  const name = s.name.replace(/^mcp__.*?__/, '');
  const failed = s.isError ? ' (failed)' : '';
  if (name === 'Bash') return `Ran ${code((field(s.input, 'command') || field(s.input, 'description')).split('\n')[0].slice(0, 120))}${failed}`;
  if (/^(Read|Edit|Write|MultiEdit|NotebookEdit)$/.test(name)) return `${name === 'Read' ? 'Read' : name === 'Write' ? 'Wrote' : 'Edited'} ${code(field(s.input, 'file_path', 'notebook_path', 'path') || 'a file')}${failed}`;
  if (name === 'Grep' || name === 'Glob') return `Searched ${code(field(s.input, 'pattern'))}${failed}`;
  return `Used ${name}${failed}`;
}

/** Files the chat changed, in first-touched order. */
export function filesChanged(rows: ExportRow[]): string[] {
  const out: string[] = [];
  for (const r of rows) {
    if (r.kind !== 'tools') continue;
    for (const s of r.steps) {
      if (s.isError || !/^(Edit|Write|MultiEdit|NotebookEdit)$/.test(s.name)) continue;
      const f = field(s.input, 'file_path', 'notebook_path', 'path');
      if (f && !out.includes(f)) out.push(f);
    }
  }
  return out;
}

/** Close a code fence left open with the same character and at least the same length, as CommonMark requires. */
function closeFences(t: string): string {
  let open = '';
  for (const line of t.split(/\r?\n/)) {
    const m = /^\s*(`{3,}|~{3,})(.*)$/.exec(line);
    if (!m) continue;
    if (!open) open = m[1];
    else if (m[1][0] === open[0] && m[1].length >= open.length && !m[2].trim()) open = '';
  }
  return open ? `${t}\n${open}` : t;
}

export function chatMarkdown(meta: ExportMeta, rows: ExportRow[]): string {
  // Saved history can reach back before the session the live state knows about.
  const first = rows.find((r): r is Extract<ExportRow, { kind: 'message' }> => r.kind === 'message' && !!r.ts)?.ts;
  if (first && (!meta.started || first < meta.started)) meta = { ...meta, started: first };
  const facts = [
    meta.host && `Machine: ${meta.host}`,
    meta.cwd && `Folder: \`${meta.cwd}\`${meta.branch ? ` on \`${meta.branch}\`` : ''}`,
    meta.model && `Model: ${meta.model}`,
    meta.started && `Started: ${when(meta.started)}`,
    meta.updated && `Last active: ${when(meta.updated)}`,
    (meta.tokens !== undefined || meta.cost != null) && `Usage: ${[tokens(meta.tokens), money(meta)].filter(Boolean).join(', ')}`,
  ].filter(Boolean);
  const out = [`# ${meta.title}`, '', ...facts.map((f) => `- ${f}`), ''];
  if (meta.partial) out.push('Earlier messages were not loaded; this export starts partway through.', '');
  let tools: string[] = [];
  const flush = () => { if (tools.length) { out.push(...tools.map((t) => `- ${t}`), ''); tools = []; } };
  for (const r of rows) {
    if (r.kind === 'tools') { tools.push(...r.steps.map(stepLine)); continue; }
    if (r.kind === 'dispatch') { tools.push(`Sent ${r.agentType}: ${r.task}${r.reason && r.reason !== 'No Reason provided' ? ` (${r.reason})` : ''}`); continue; }
    flush();
    // A reply cut off mid code block would swallow every later heading, so close any open fence.
    if (r.kind === 'message') out.push(`## ${r.mine ? 'You' : 'Assistant'}${r.ts ? ` · ${when(r.ts)}` : ''}`, '', closeFences(r.text.trim()), '');
    else if (r.kind === 'continuation') out.push('_Continued automatically._', '');
    else if (r.kind === 'error') out.push(`> Error: ${r.text}`, '');
  }
  flush();
  return `${out.join('\n').trim()}\n`;
}

const clip = (t: string, n: number) => {
  const flat = t.replace(/\s+/g, ' ').trim();
  return flat.length > n ? `${flat.slice(0, n - 1).trimEnd()}…` : flat;
};

/** A short handoff: what was asked, where it stands, what changed. */
export function chatSummary(meta: ExportMeta, rows: ExportRow[]): string {
  const messages = rows.filter((r): r is Extract<ExportRow, { kind: 'message' }> => r.kind === 'message');
  const ask = messages.find((m) => m.mine);
  const reply = [...messages].reverse().find((m) => !m.mine && !m.streaming);
  const agents = rows.filter((r): r is Extract<ExportRow, { kind: 'dispatch' }> => r.kind === 'dispatch');
  const files = filesChanged(rows);
  const where = [meta.host, meta.cwd ? base(meta.cwd) : '', meta.branch ?? ''].filter(Boolean).join(' / ');
  const lines = [
    `**${meta.title}**`,
    [where, meta.status, [tokens(meta.tokens), money(meta)].filter(Boolean).join(', ')].filter(Boolean).join(' · '),
    '',
  ];
  if (ask) lines.push(`Asked: ${clip(ask.text, 280)}`);
  if (reply) lines.push(`Latest: ${clip(reply.text, 600)}`);
  if (agents.length) lines.push(`Agents: ${agents.length} (${[...new Set(agents.map((a) => a.agentType))].join(', ')})`);
  if (files.length) lines.push(`Files changed: ${files.slice(0, 8).map((f) => code(base(f))).join(', ')}${files.length > 8 ? ` and ${files.length - 8} more` : ''}`);
  return `${lines.join('\n').trim()}\n`;
}

export function fileName(title: string, at = new Date()): string {
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 60) || 'chat';
  const day = `${at.getFullYear()}-${String(at.getMonth() + 1).padStart(2, '0')}-${String(at.getDate()).padStart(2, '0')}`;
  return `${day}-${slug}.md`;
}
