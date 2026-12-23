/**
 * Posts or edits the ChatOps status note in the user's thread.
 * Dry-run callers skip this helper and only log.
 */
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { VcsWriter } from '../ports/index.ts';

export async function postChatStatus(
  writer: Pick<VcsWriter, 'addDiscussionNote' | 'createNote'>,
  input: {
    projectId: string;
    mrIid: number;
    discussionId: string | undefined;
    body: string;
  },
): Promise<number> {
  if (isPresent(input.discussionId)) {
    const note = await writer.addDiscussionNote(
      input.projectId,
      input.mrIid,
      input.discussionId,
      input.body,
    );
    return note.id;
  }

  const note = await writer.createNote(input.projectId, input.mrIid, input.body);
  return note.id;
}

export async function updateChatStatus(
  writer: Pick<VcsWriter, 'updateNote'>,
  input: { projectId: string; mrIid: number; noteId: number; body: string },
): Promise<void> {
  await writer.updateNote(input.projectId, input.mrIid, input.noteId, input.body);
}
