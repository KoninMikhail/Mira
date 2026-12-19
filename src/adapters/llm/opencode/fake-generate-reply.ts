import type { OpenCodeTokens } from './open-code-tokens.ts';

export interface FakeGenerateReply {
  text?: string;
  tokens?: OpenCodeTokens;
  error?: unknown;
  hang?: boolean;
  delayMs?: number;
}
