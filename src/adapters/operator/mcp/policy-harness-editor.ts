import type { PolicyConfig } from '../../../core/policy/index.ts';

/**
 * Policy file. `writePolicy` throws on validation failure and must not persist in that case; it
 * returns the policy to apply in memory.
 */
export interface PolicyHarnessEditor {
  readPolicy(): PolicyConfig | Promise<PolicyConfig>;
  writePolicy(config: PolicyConfig): PolicyConfig | Promise<PolicyConfig>;
}
