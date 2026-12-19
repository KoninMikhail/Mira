/**
 * Generic bounded-concurrency worker loop. Pulls {@link ReviewJob}s from a
 * {@link JobSource}, invokes an injected handler, and keeps running until the
 * source is drained/closed or the abort signal fires (docs/04-architecture/review-pipeline.md
 * §2.3).
 */
import type { ReviewJob } from '../domain/index.ts';

/** Minimal pull interface for the worker. The queue adapter implements this. */
export interface JobSource {
  take(signal?: AbortSignal): Promise<ReviewJob | undefined>;
  /** Confirm the job after the handler succeeds. Omitted by queues that already removed it. */
  ack?(job: ReviewJob): Promise<void>;
  /** Drop the job after the handler throws. Omitted by queues that already removed it. */
  nack?(job: ReviewJob): Promise<void>;
}

export interface RunWorkerOptions {
  queue: JobSource;
  handler: (job: ReviewJob) => Promise<void>;
  concurrency: number;
  signal?: AbortSignal;
  logger?: { error(msg: string): void };
}

/**
 * Process jobs from `queue` with at most `concurrency` handlers in flight.
 * Handler errors are logged and do not stop the loop or other jobs.
 */
export async function runWorker(options: RunWorkerOptions): Promise<void> {
  const { queue, handler, concurrency, logger } = options;
  const signal = options.signal;

  const runOne = async (): Promise<void> => {
    while (true) {
      if (signal?.aborted)
        return;

      const job = signal
        ? await queue.take(signal)
        : await queue.take();

      if (!job)
        return;

      try {
        await handler(job);
      } catch (err: unknown) {
        const msg = err instanceof Error
          ? err.message
          : String(err);

        logger?.error(msg);

        try {
          await queue.nack?.(job);
        } catch (nackErr: unknown) {
          const nackMsg = nackErr instanceof Error
            ? nackErr.message
            : String(nackErr);

          logger?.error(nackMsg);
        }
        continue;
      }

      try {
        await queue.ack?.(job);
      } catch (err: unknown) {
        const msg = err instanceof Error
          ? err.message
          : String(err);

        logger?.error(msg);
      }
    }
  };

  const workers = Array.from({ length: concurrency }, () => runOne());
  await Promise.all(workers);
}
