import type { LivePolicySource } from './live-policy-source.ts';
import type { PolicyHarnessEditor } from './policy-harness-editor.ts';
import type { ReviewStatusQuery } from './review-status-query.ts';
import type { SecretsPresence } from './secrets-presence.ts';

export type { PolicyConfig } from '../../../core/policy/index.ts';

/** Dependencies of {@link createOperatorMcpServer}. */
export interface OperatorMcpDeps {
  status: ReviewStatusQuery;
  editor: PolicyHarnessEditor;
  livePolicy: LivePolicySource;
  secrets: SecretsPresence;
}
