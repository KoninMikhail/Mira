/**
 * Operator port for the policy file.
 * Pure contract plus an in-memory policy holder. No filesystem, no env, no secrets.
 * The file-backed implementation lives in `adapters/operator/policy-harness.ts`.
 */
import type { PolicyConfig } from '../policy/index.ts';

export interface PolicyHarnessEditor {
  readPolicy(): Promise<PolicyConfig>;
  writePolicy(config: PolicyConfig): Promise<PolicyConfig>;
}

/**
 * In-memory policy the process already loaded. The HTTP layer replaces it
 * with the {@link PolicyHarnessEditor.writePolicy} return value after a
 * successful write. This holder does not validate or touch the disk.
 */
export class LivePolicySource {
  #current: PolicyConfig;

  constructor(initial: PolicyConfig) {
    this.#current = initial;
  }

  current(): PolicyConfig {
    return this.#current;
  }

  replace(next: PolicyConfig): void {
    this.#current = next;
  }
}
