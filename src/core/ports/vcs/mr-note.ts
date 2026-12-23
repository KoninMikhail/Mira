/** A note (comment) on a merge request. */
export interface MrNote {
  id: number;
  body: string;
  /** Author username, when known. */
  author?: string;
  /** Original diff anchor, which may have moved since the discussion started. */
  position?: { path: string; line?: number };
  /** GitLab system notes (state changes etc.); never authored by the bot. */
  system: boolean;
}
