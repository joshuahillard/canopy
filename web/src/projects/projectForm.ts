/** The first word of a project name with 3 letters or more, lowercase: the default "Chats about" list. Later words ("self", "service") are too broad to file chats by. */
export const nameKeywords = (name: string): string[] => name.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length >= 3).slice(0, 1);

/** The POST /api/projects body for the New project form: a blank folder is left out, and keywords go as a topic. */
export function newProjectBody(f: { name: string; host: string; folder: string; color: string | null; chatsAbout: string }) {
  const keywords = f.chatsAbout.split(',').map((w) => w.trim()).filter(Boolean);
  return {
    name: f.name.trim(), host: f.host, color: f.color,
    ...(f.folder.trim() && { folder: f.folder.trim() }),
    ...(keywords.length && { topic: { keywords } }),
  };
}
