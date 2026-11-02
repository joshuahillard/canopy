/** Rows that share a name but come from different files get their vault path added, so two same-titled boards never look alike. */
export function tagSameNames<T extends { path: string }>(rows: T[], name: (r: T) => string, tag: (r: T, where: string) => T): T[] {
  return rows.map((r) => (rows.some((o) => o.path !== r.path && name(o) === name(r)) ? tag(r, r.path.replace(/\.md$/i, '')) : r));
}
