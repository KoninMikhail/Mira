/** Built-in values a pack inherits when no pack in its chain sets them. */
import type { RepoRulesSettings, ReviewSettings } from '../ports/index.ts';

export const DEFAULT_REVIEW_SETTINGS: Readonly<ReviewSettings> = {
  maxChunkTokens: 60_000,
  estimate: 'bytes',
  attempts: 2,
  mode: 'chunked',
};

export const DEFAULT_REPO_RULES: Readonly<RepoRulesSettings> = { maxBytes: 49_152 };

export const MAX_EXTENDS_DEPTH = 8;
export const PACK_NAME_PATTERN = /^[a-z0-9][a-z0-9._-]{0,62}$/;
export const ENGINE_NAME_PATTERN = /^[a-z][a-z0-9-]{0,31}$/;
export const MAX_CHUNK_TOKENS = 10_000_000;
export const MAX_ATTEMPTS = 5;
export const MAX_RULES_BYTES = 1_048_576;
