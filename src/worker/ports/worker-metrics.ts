/** Metrics for the worker runtime. Implementations live in `src/adapters/*`. */
import type { FailureClass, TokenUsage, WorkerKind } from '../../contracts/worker/index.ts';

export interface WorkerMetrics {
  commandFinished(kind: WorkerKind, outcome: 'succeeded' | FailureClass, seconds: number): void;
  tokensUsed(model: string, usage: TokenUsage): void;
}
