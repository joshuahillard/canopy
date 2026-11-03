export function safeHref(href: string): string | undefined {
  try {
    const url = new URL(href, window.location.href);
    if (url.protocol === 'obsidian:') return /^obsidian:\/\/open\?/.test(url.href) ? url.href : undefined; // board lane: open only
    return ['http:', 'https:', 'mailto:'].includes(url.protocol) ? url.href : undefined;
  } catch { return undefined; }
}
