/** In-memory result sink. */
import type { WorkerResult } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { ResultPublishError, type ResultSink } from '../ports/index.ts';

export class InMemoryResultSink implements ResultSink {
  readonly published: WorkerResult[] = [];
  readonly #failures: Array<'unroutable' | 'failed' | 'unavailable'> = [];

  failNext(status: 'unroutable' | 'failed' | 'unavailable'): void {
    this.#failures.push(status);
  }

  publish(result: WorkerResult): Promise<void> {
    const status = this.#failures.shift();
    if (isPresent(status))
      return Promise.reject(new ResultPublishError(status, 'fake failure'));
    this.published.push(result);
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}
