import type { ReviewResult } from '../../../contracts/worker/index.ts';
import type { JobKey } from '../../domain/index.ts';
import type { ReviewKey, StateStore } from '../state/index.ts';

function jobKeyOf(key: JobKey): string {
  return `${key.projectId}\u0000${String(key.mrIid)}\u0000${key.headSha}`;
}

function reviewKeyOf(key: ReviewKey): string {
  return `${jobKeyOf(key)}\u0000${key.promptVersion}\u0000${key.partitionVersion}`;
}

/** In-memory state store keyed by the full {@link ReviewKey}. */
export class InMemoryStateStore implements StateStore {
  private readonly records = new Map<string, ReviewResult>();

  seen(key: ReviewKey): Promise<boolean> {
    return Promise.resolve(this.records.has(reviewKeyOf(key)));
  }

  record(key: ReviewKey, result: ReviewResult): Promise<void> {
    this.records.set(reviewKeyOf(key), result);
    return Promise.resolve();
  }
}
