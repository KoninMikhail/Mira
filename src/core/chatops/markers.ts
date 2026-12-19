/**
 * Reply marker embedded in Mira conversational notes.
 * Loop prevention: a note that already carries it is Mira's own reply.
 */

/** Hidden marker prefixed to conversational replies (loop-prevention). */
export const REPLY_MARKER = '<!-- mira:reply -->';
