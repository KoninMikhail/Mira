import { FINDING_MARKER_RE } from '../../../core/chatops/index.ts';
import type { MrDiscussion } from '../../../core/ports/index.ts';

/** Extract fingerprint from the first note of a discussion, when marked. */
export function fingerprintFromDiscussion(discussion: MrDiscussion): string | undefined {
  const firstNote = discussion.notes[0];

  if (!firstNote)
    return undefined;

  const match = FINDING_MARKER_RE.exec(firstNote.body);
  return match?.[1];
}
