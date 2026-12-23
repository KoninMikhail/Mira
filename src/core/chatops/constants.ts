/** A standalone mention, not an email, escaped tag, URL or longer GitLab username. */
export const MIRA_MENTION = /(?<![\p{L}\p{N}_@./\\"'«“‘-])@mira(?![\p{L}\p{N}_-]|\.[\p{L}\p{N}])/iu;

/** Characters of a head SHA shown in chat status. */
export const SHORT_SHA_LENGTH = 8;

/** Hidden marker for the single MR summary note. */
export const SUMMARY_MARKER = '<!-- mira:summary -->';

/** Extract a finding fingerprint from a note/discussion body, if present. */
export const FINDING_MARKER_RE = /<!-- mira:finding:([a-f0-9]+) -->/;
