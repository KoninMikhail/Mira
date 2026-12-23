/** Map a VCS discussion to assistant transcript turns. */
import type { ThreadMessage } from '../../contracts/worker/index.ts';
import { isMiraReply, isMiraStatus, miraThreadKind } from '../chatops/index.ts';
import type { MrDiscussion } from '../ports/index.ts';

export function threadMessages(
  discussion: MrDiscussion,
  botUsername: string | undefined,
  beforeNoteId?: number,
): ThreadMessage[] {
  const messages: ThreadMessage[] = [];
  for (const note of discussion.notes) {
    // A delayed webhook may already see later replies. The question is sent separately.
    if (beforeNoteId !== undefined && note.id >= beforeNoteId)
      continue;
    if (note.system || isMiraStatus(note.body))
      continue;

    const role: ThreadMessage['role'] = isMiraRole(note.body, note.author, botUsername)
      ? 'mira'
      : 'user';
    const message: ThreadMessage = { role, body: note.body };

    if (note.author !== undefined)
      message.author = note.author;

    messages.push(message);
  }
  return messages;
}

function isMiraRole(
  body: string,
  author: string | undefined,
  botUsername: string | undefined,
): boolean {
  if (author && botUsername)
    return author.toLowerCase() === botUsername.toLowerCase();
  return isMiraReply(body) || !!miraThreadKind(body);
}
