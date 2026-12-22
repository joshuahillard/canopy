import { inFolder } from './projects/folder.ts';
import type { Project, Row } from './sidebarRows';

/** A path as whole lowercase segments wrapped in slashes, so a name matches a folder, never part of one. */
const segments = (path: string) => `/${path.toLowerCase().split(/[\\/]+/).filter(Boolean).join('/')}/`;

export const inProject = (r: Row, p: Project) => {
  // A topic project with no folder holds the chats the server filed under its name.
  if (p.sp?.topic && !p.sp.folder) return r.project.toLowerCase() === p.name.toLowerCase();
  if (!p.host) {
    const name = segments(p.match ?? p.name);
    return name !== '//' && (segments(r.project).includes(name) || segments(r.cwd).includes(name));
  }
  const where = r.root || r.cwd;
  const mapped = p.sp?.folders?.[r.host];
  if (p.sp?.folders && mapped !== undefined) return inFolder(where, mapped);
  return r.host === p.host && (!p.sp?.folder || inFolder(where, p.sp.folder));
};

/** The folder a machine project holds for a chat's host; longer means closer to the chat. */
const depth = (r: Row, p: Project) => {
  const f = p.sp?.folders?.[r.host] ?? p.sp?.folder ?? '';
  return f.replace(/[\\/]+$/, '').split(/[\\/]/).length * Number(!!f);
};

/** A chat shows under the closest machine project only: a project inside another project's folder takes its chats. */
export const inClosestProject = (r: Row, p: Project, peers: Project[]) => {
  if (!inProject(r, p)) return false;
  if (!p.host) return true;
  const d = depth(r, p);
  return !peers.some((q) => q !== p && q.host && inProject(r, q) && depth(r, q) > d);
};
/** Sidebar projects a chat on this host can be moved into: name and the folder for that host. */
export const projectChoices = (projects: Project[], host: string) => projects.flatMap((p) => {
  const folder = p.sp?.folders?.[host] ?? (p.host === host ? p.sp?.folder : null);
  return folder ? [{ name: p.name, folder }] : [];
});
export const projectTip = (r: Row) => (r.why ? `Project: ${r.project}, matched: ${r.why}` : '');
