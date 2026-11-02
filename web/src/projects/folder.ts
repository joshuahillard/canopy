const norm = (p: string) => p.split(String.fromCharCode(92)).join('/').replace(/\/+$/, '');

export function inFolder(cwd: string, folder: string | null): boolean {
  if (!folder) return true;
  if (!cwd) return false;
  let c = norm(cwd);
  let f = norm(folder);
  if (/^[a-z]:/i.test(c) || /^[a-z]:/i.test(f)) { c = c.toLowerCase(); f = f.toLowerCase(); }
  return c === f || c.startsWith(f + '/');
}
