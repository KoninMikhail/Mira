import type { MrNote } from './mr-note.ts';

/** A discussion thread on a merge request (one or more notes). */
export interface MrDiscussion {
  id: string;
  notes: MrNote[];
  /** True when the discussion is resolvable and currently resolved. */
  resolved: boolean;
  /** True for a standalone note rather than a resolvable thread. */
  individualNote: boolean;
}
