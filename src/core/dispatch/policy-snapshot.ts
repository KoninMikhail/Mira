import type { PolicySnapshot } from '../../contracts/worker/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';

export function policySnapshot(policy: ProjectPolicy, maxFindings: number): PolicySnapshot {
  return {
    locale: policy.locale,
    strictness: policy.strictness,
    ignoredGlobs: [...policy.ignoredGlobs],
    maxFindings,
  };
}
