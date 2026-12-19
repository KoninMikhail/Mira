import type { JobKey, ReviewJob } from '../../domain/index.ts';
import type { Queue } from '../queue/index.ts';

function jobKeyOf(key: JobKey): string {
  return `${key.projectId}\u0000${String(key.mrIid)}\u0000${key.headSha}`;
}

/** FIFO in-memory queue that dedups by {@link JobKey} while a job is pending. */
export class InMemoryQueue implements Queue {
  private readonly jobs: ReviewJob[] = [];
  private readonly pending = new Set<string>();

  enqueue(job: ReviewJob): Promise<boolean> {
    const key = jobKeyOf(job);

    if (this.pending.has(key))
      return Promise.resolve(false);

    this.pending.add(key);
    this.jobs.push(job);
    return Promise.resolve(true);
  }

  dequeue(): Promise<ReviewJob | undefined> {
    const job = this.jobs.shift();

    if (job)
      this.pending.delete(jobKeyOf(job));

    return Promise.resolve(job);
  }

  size(): Promise<number> {
    return Promise.resolve(this.jobs.length);
  }
}
