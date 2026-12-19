import type { PolicyConfig } from '../../../core/policy/index.ts';

/**
 * In-memory policy the process already loaded. `replace` runs only after
 * `writePolicy` resolves, with that return value.
 */
export interface LivePolicySource {
  current(): PolicyConfig;
  replace(next: PolicyConfig): void | Promise<void>;
}
