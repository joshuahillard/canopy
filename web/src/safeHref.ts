/** Opens a file:/// link on the PC that runs Canopy: the folder, a picture or text file, or the file shown in its folder. */
export async function openFileLink(href: string): Promise<string | null> {
  try {
    const r = await fetch('/api/open-path', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ href }) });
    if (r.ok) return null;
    return ((await r.json().catch(() => null)) as { error?: string } | null)?.error ?? 'Could not open the file.';
  } catch { return 'Could not reach Canopy.'; }
}

/** The path a file link points at, for its tooltip; a malformed escape shows the link as written. */
export function fileTitle(href: string): string {
  const raw = href.replace(/^file:\/\/\//, '');
  try { return decodeURI(raw); } catch { return raw; }
}

/** A file:/// link in a chat, for openFileLink only. Never use it as a page href that navigates. */
export function fileHref(href: string): string | undefined {
  // A bare absolute path (/Users/me/notes.md, C:\work\a.txt) is a file link too; the agent writes those more often than file:///.
  const enc = (p: string) => encodeURI(p).replace(/\?/g, '%3F').replace(/#/g, '%23'); // ? and # are path characters here, not a query or fragment
  if (/^\/(?!\/)/.test(href)) href = `file://${enc(href)}`;
  else if (/^[A-Za-z]:[\\/]/.test(href)) href = `file:///${enc(href.replace(/\\/g, '/'))}`;
  try { const url = new URL(href); return url.protocol === 'file:' && (!url.host || url.host === 'localhost') ? url.href : undefined; } catch { return undefined; }
}

export function safeHref(href: string): string | undefined {
  // An empty link would resolve to the page itself.
  if (!href.trim()) return undefined;
  try {
    const url = new URL(href, window.location.href);
    if (url.protocol === 'obsidian:') return /^obsidian:\/\/open\?/.test(url.href) ? url.href : undefined; // board lane: open only
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
}
