import type { InlinePosition } from './inline-position.ts';
import type { MrDiscussion } from './mr-discussion.ts';
import type { MrNote } from './mr-note.ts';

/**
 * Write-side access to a VCS (phase 2). Low-level note/discussion/approval
 * primitives under the bot account; idempotent publication policy lives in the
 * `GitLabPublisher`, not here.
 */
export interface VcsWriter {
  /** List all notes on the MR (used for marker-based idempotency). */
  listNotes(projectId: string, mrIid: number): Promise<MrNote[]>;
  /** Create a general (non-diff) note on the MR. */
  createNote(projectId: string, mrIid: number, body: string): Promise<MrNote>;
  /** Edit an existing note (e.g. refresh the single summary comment). */
  updateNote(projectId: string, mrIid: number, noteId: number, body: string): Promise<MrNote>;
  /** Delete a verified, standalone temporary bot note. */
  deleteNote(projectId: string, mrIid: number, noteId: number): Promise<void>;
  /** List all discussions on the MR. */
  listDiscussions(projectId: string, mrIid: number): Promise<MrDiscussion[]>;
  /** Fetch one discussion by id (for Note-hook thread replies). */
  getDiscussion(projectId: string, mrIid: number, discussionId: string): Promise<MrDiscussion>;
  /** Append a note to an existing discussion thread. */
  addDiscussionNote(
    projectId: string,
    mrIid: number,
    discussionId: string,
    body: string,
  ): Promise<MrNote>;
  /** Create a discussion; inline when `position` is given, otherwise general. */
  createDiscussion(
    projectId: string,
    mrIid: number,
    body: string,
    position?: InlinePosition,
  ): Promise<MrDiscussion>;
  /** Resolve or unresolve a resolvable discussion thread. */
  resolveDiscussion(
    projectId: string,
    mrIid: number,
    discussionId: string,
    resolved: boolean,
  ): Promise<void>;
  /**
   * Record the bot account's MR approval pinned to `sha` (GitLab rejects a
   * mismatch with current HEAD). Consultative signal only — not a merge gate.
   */
  approveMr(projectId: string, mrIid: number, sha: string): Promise<void>;
  /** Remove the bot account's own approval (does not touch other approvers). */
  unapproveMr(projectId: string, mrIid: number): Promise<void>;
  /** Replace the MR description (ChatOps rewrite-description). */
  updateMrDescription(projectId: string, mrIid: number, description: string): Promise<void>;
}
