// Turns a stored tool_response into the text a person reads: command output, file text or result text.
// Large responses arrive clipped as { _truncated, text } holding the start of their JSON.

const FIELDS = ['stdout', 'stderr', 'content', 'output', 'result', 'text'];
const CUT = '\n… (cut off)';

/** Decode the inside of a JSON string literal that may be cut off before its closing quote. */
function decodePartial(body: string): string | null {
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '"') { body = body.slice(0, i); break; }
    if (body[i] !== '\\') continue;
    // An escape the cut split in half ends the text before it.
    if (body[i + 1] === 'u' ? !/^[0-9a-fA-F]{4}/.test(body.slice(i + 2)) : i + 1 === body.length) { body = body.slice(0, i); break; }
    i++;
  }
  try { return JSON.parse(`"${body}"`); } catch { return null; }
}

function partialString(json: string, field: string): string | null {
  const start = json.indexOf(`"${field}":"`);
  return start < 0 ? null : decodePartial(json.slice(start + field.length + 4));
}

/** Pull the query and each result's title and url out of a clipped WebSearch response. */
function searchLines(json: string): string[] {
  const lines: string[] = [];
  let title = '';
  for (const m of json.matchAll(/"(query|title|url)":"/g)) {
    const value = decodePartial(json.slice(m.index! + m[0].length));
    if (!value) continue;
    if (m[1] === 'query') lines.push(`Search: ${value}`);
    else if (m[1] === 'title') { if (title) lines.push(title); title = value; }
    else { lines.push(`${title} ${value}`.trim()); title = ''; }
  }
  if (title) lines.push(title);
  return lines;
}

function fromValue(value: unknown): string | null {
  if (typeof value === 'string') return value;
  if (Array.isArray(value)) {
    const texts = value.map(fromValue).filter((t): t is string => t !== null);
    return texts.length ? texts.join('\n') : null;
  }
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  if (record._truncated && typeof record.text === 'string') {
    try { return fromValue(JSON.parse(record.text)) ?? record.text; } catch { /* clipped JSON */ }
    const parts = FIELDS.map(f => partialString(record.text as string, f)).filter((p): p is string => !!p)
      .map(p => /^\s*[[{]"/.test(p) ? toolOutputText(p) : p);
    const lines = parts.length ? parts : searchLines(record.text as string);
    if (!lines.length) return record.text as string;
    const text = lines.join('\n');
    return text.endsWith(CUT) ? text : text + CUT;
  }
  if ('stdout' in record || 'stderr' in record) return [record.stdout, record.stderr].filter(t => typeof t === 'string' && t).join('\n');
  if (record.file && typeof record.file === 'object') return fromValue((record.file as Record<string, unknown>).content);
  for (const field of FIELDS) if (field in record) { const text = fromValue(record[field]); if (text !== null) return text; }
  return null;
}

export function toolOutputText(value: unknown): string {
  // Trail entries keep the response as clipped JSON text, sometimes escaped a second time.
  if (typeof value === 'string' && /^\s*[[{]\\"/.test(value)) value = decodePartial(value.trim()) ?? value;
  if (typeof value === 'string' && /^\s*[[{]"/.test(value)) value = { _truncated: true, text: value };
  const text = fromValue(value);
  return text ?? JSON.stringify(value, null, 2);
}
