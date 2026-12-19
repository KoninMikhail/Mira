/** Process-local dedup. Correct for one producer process; not across containers. */
import type { PendingDedup } from './types.ts';

export class MemoryPendingDedup implements PendingDedup {
  private readonly keys = new Set<string>();

  claim(key: string): Promise<boolean> {
    if (this.keys.has(key))
      return Promise.resolve(false);

    this.keys.add(key);
    return Promise.resolve(true);
  }

  release(key: string): Promise<void> {
    this.keys.delete(key);
    return Promise.resolve();
  }
}
