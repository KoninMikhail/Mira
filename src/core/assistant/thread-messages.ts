/** Map a VCS discussion to assistant transcript turns. */
import type { ThreadMessage } from '../../contracts/worker/index.ts';
import { isMiraReply, miraThreadKind } from '../chatops/index.ts';
import type { MrDiscussion } from '../ports/index.ts';

export function threadMessages(
  discussion: MrDiscussion,
  botUsername: string | undefined,
): ThreadMessage[] {
  const messages: ThreadMessage[] = [];
  for (const note of discussion.notes) {
    if (note.system)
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
  if (isMiraReply(body) || miraThreadKind(body))
    return true;

  if (author === undefined)
    return false;

  if (!botUsername)
    return false;

  return author.toLowerCase() === botUsername.toLowerCase();
}
