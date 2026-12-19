import type { TokenUsage } from '../../../contracts/worker/index.ts';
import type { OpenCodeTokens } from './open-code-tokens.ts';

export function mapUsage(tokens: OpenCodeTokens): TokenUsage {
  return {
    inputTokens: tokens.input,
    outputTokens: tokens.output,
    totalTokens:
      tokens.input + tokens.output + tokens.reasoning + tokens.cache.read + tokens.cache.write,
    ...(tokens.cache.read > 0
      ? { cacheReadTokens: tokens.cache.read }
      : {}),
    ...(tokens.cache.write > 0
      ? { cacheWriteTokens: tokens.cache.write }
      : {}),
    ...(tokens.reasoning > 0
      ? { reasoningTokens: tokens.reasoning }
      : {}),
  };
}
