import type { TreeArtProps } from './treeArtProps';

/** Placeholder until the illustrative renderer lands. */
export function TreeArt({ tree }: TreeArtProps) {
  return <div className="p-4 text-[13px] text-text-3">{tree.branches.length} branches</div>;
}
