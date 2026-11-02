import type { CanopyTree } from './treeModel.ts';

/** Props every tree renderer takes. The shell (CanopyTree.tsx) owns view mode, Follow, legend and the replay scrubber. */
export interface TreeArtProps {
  tree: CanopyTree;
  /** Wall clock in ms, ticks once a second while visible. */
  now: number;
  /** True when the scrubber holds a past moment; nothing should pulse. */
  replaying: boolean;
  /** Keep the newest running branch in view and pan to new growth. */
  follow: boolean;
  reduced: boolean;
  selected: string | null;
  onSelect: (id: string | null) => void;
  /** Open this branch's dispatch in the chat (or the chat itself for the trunk). */
  onOpen: (id: string) => void;
}
