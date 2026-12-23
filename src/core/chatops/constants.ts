/** `@mira` mention that does not match longer names like `@mirage`. */
export const MIRA_MENTION = /@mira(?!\w)/i;

/** Characters of a head SHA shown in chat status. */
export const SHORT_SHA_LENGTH = 8;

/** Hidden marker for the single MR summary note. */
export const SUMMARY_MARKER = '<!-- mira:summary -->';

/** Extract a finding fingerprint from a note/discussion body, if present. */
export const FINDING_MARKER_RE = /<!-- mira:finding:([a-f0-9]+) -->/;
