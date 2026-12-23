import type { CiJob } from '../../ports/index.ts';
import { CI_GRACE_MS, CI_WAIT_TIMEOUT_MS } from '../constants.ts';
import type { PresenceKind } from '../types.ts';
import { classifyRequiredCi } from './classify-required-ci.ts';

export interface ResolvePresenceKindInput {
  jobs: readonly CiJob[];
  pipelineStatus?: string | undefined;
  nowMs: number;
  enqueuedAtMs: number;
  graceMs?: number;
  timeoutMs?: number;
}

/**
 * Map raw CI + job age onto a presence kind. Fresh MRs with no pipeline yet
 * wait out a short grace window; stuck required jobs eventually time out.
 */
export function resolvePresenceKind(input: ResolvePresenceKindInput): PresenceKind {
  const graceMs = input.graceMs ?? CI_GRACE_MS;
  const timeoutMs = input.timeoutMs ?? CI_WAIT_TIMEOUT_MS;
  const age = Math.max(0, input.nowMs - input.enqueuedAtMs);
  const raw = classifyRequiredCi(input.jobs, input.pipelineStatus);

  if (raw === 'none' && input.jobs.length === 0 && !input.pipelineStatus && age < graceMs)
    return 'wait';

  if (raw === 'running' && age >= timeoutMs)
    return 'timeout';

  if (raw === 'running')
    return 'wait';

  if (raw === 'green')
    return 'green';

  if (raw === 'red')
    return 'red';

  return 'none';
}
