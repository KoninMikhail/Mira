/** Deterministic Note-hook router. Thread ownership never implies consent to chat. */
import type { MrDiscussion } from '../ports/index.ts';
import { isMiraReply } from './is-mira-reply.ts';
import { isMiraStatus } from './is-mira-status.ts';
import { miraRequest } from './mira-request.ts';
import { miraThreadKind } from './mira-thread-kind.ts';
import { parseRequestCommand } from './parse-chat-ops.ts';
import type { ChatOpsCommand } from './types.ts';

export type NoteSkipReason = 'system' | 'bot' | 'update' | 'own-reply' | 'unrelated';

export type NoteIntent =
  | { kind: 'skip'; reason: NoteSkipReason }
  | { kind: 'command'; command: ChatOpsCommand }
  | { kind: 'unknown' }
  | { kind: 'chat'; channel: 'thread' | 'root' };

export interface ClassifyNoteInput {
  body: string;
  system: boolean;
  /** GitLab note action; missing / `create` are treated as create. */
  action: string;
  author?: string;
  botUsername?: string;
  discussion?: MrDiscussion;
}

export function classifyNote(input: ClassifyNoteInput): NoteIntent {
  if (input.system)
    return { kind: 'skip', reason: 'system' };

  if (input.action !== '' && input.action !== 'create')
    return { kind: 'skip', reason: 'update' };

  const ownReply = isMiraReply(input.body);
  const ownStatus = isMiraStatus(input.body);
  const header = input.body.trimStart().split('\n', 1)[0] ?? '';
  const ownReview = header.startsWith('<!--') && !!miraThreadKind(header);
  const ownNote = ownReply || ownStatus || ownReview;
  if (ownNote)
    return { kind: 'skip', reason: 'own-reply' };

  if (isBotAuthor(input.author, input.botUsername))
    return { kind: 'skip', reason: 'bot' };

  const request = miraRequest(input.body);
  if (request === undefined)
    return { kind: 'skip', reason: 'unrelated' };

  const command = parseRequestCommand(request);
  if (command)
    return { kind: 'command', command };

  // Malformed controls and playful non-requests do not need a checkout.
  if (/^(?:un)?ignore(?:\s+…)?$|^\/[\w-]+(?:\s|$)|^(?:танцуй|dance)[!.]*$/iu.test(request))
    return { kind: 'unknown' };

  if (input.discussion && !input.discussion.individualNote)
    return { kind: 'chat', channel: 'thread' };

  return { kind: 'chat', channel: 'root' };
}

function isBotAuthor(author: string | undefined, botUsername: string | undefined): boolean {
  if (author === undefined)
    return false;

  if (!botUsername)
    return false;

  return author.toLowerCase() === botUsername.toLowerCase();
}
