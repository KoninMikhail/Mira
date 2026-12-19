/**
 * Command intake and confirmed result publication. A delivery is acknowledged
 * only after publish resolves. Implementations live in `src/adapters/*`.
 */
import type { WorkerResult } from '../../contracts/worker/index.ts';

export interface CommandDelivery {
  readonly body: Buffer;
  readonly redelivered: boolean;
  ack(): Promise<void>;
  reject(): Promise<void>;
  release(): Promise<void>;
}

export interface CommandSource {
  take(signal: AbortSignal): Promise<CommandDelivery | undefined>;
  close(): Promise<void>;
}

export class ResultPublishError extends Error {
  readonly status: 'unroutable' | 'failed' | 'unavailable';

  constructor(status: 'unroutable' | 'failed' | 'unavailable', message: string) {
    super(message);
    this.name = 'ResultPublishError';
    this.status = status;
  }
}

export interface ResultSink {
  publish(result: WorkerResult): Promise<void>;
  close(): Promise<void>;
}
