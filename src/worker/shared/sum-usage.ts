/** Add two usage snapshots. A missing side is the other side; both missing is undefined. */
import type { TokenUsage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';

function optionalTokenSum(left: number | undefined, right: number | undefined): number | undefined {
  if (!isPresent(left) && !isPresent(right))
    return undefined;

  return (left ?? 0) + (right ?? 0);
}

export function sumUsage(
  a: TokenUsage | undefined,
  b: TokenUsage | undefined,
): TokenUsage | undefined {
  if (!isPresent(a))
    return b;

  if (!isPresent(b))
    return a;

  const summed: TokenUsage = {
    inputTokens: a.inputTokens + b.inputTokens,
    outputTokens: a.outputTokens + b.outputTokens,
    totalTokens: a.totalTokens + b.totalTokens,
  };
  const cacheReadTokens = optionalTokenSum(a.cacheReadTokens, b.cacheReadTokens);
  const cacheWriteTokens = optionalTokenSum(a.cacheWriteTokens, b.cacheWriteTokens);
  const reasoningTokens = optionalTokenSum(a.reasoningTokens, b.reasoningTokens);

  if (isPresent(cacheReadTokens))
    summed.cacheReadTokens = cacheReadTokens;

  if (isPresent(cacheWriteTokens))
    summed.cacheWriteTokens = cacheWriteTokens;

  if (isPresent(reasoningTokens))
    summed.reasoningTokens = reasoningTokens;

  return summed;
}
