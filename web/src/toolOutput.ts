// Turns a stored tool_response into the text a person reads: command output, file text or result text.
// Large responses arrive clipped as { _truncated, text } holding the start of their JSON.

const FIELDS = ['stdout', 'stderr', 'content', 'output', 'result', 'text'];
const CUT = '\n… (cut off)';

/** Decode the inside of a JSON string literal that may be cut off before its closing quote. */
function decodePartial(body: string): string | null {
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '\\') i++;
    else if (body[i] === '"') { body = body.slice(0, i); break; }
  }
  body = body.replace(/\\u[0-9a-fA-F]{0,3}$|\\$/, '');
  try { return JSON.parse(`"${body}"`); } catch { return null; }
}

function partialString(json: string, field: string): string | null {
  const start = json.indexOf(`"${field}":"`);
  return start < 0 ? null : decodePartial(json.slice(start + field.length + 4));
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
    if (!parts.length) return record.text;
    const text = parts.join('\n');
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
