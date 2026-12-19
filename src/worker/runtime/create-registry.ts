/** Maps a command kind to the single handler registered for it. */
import type { WorkerKind } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { KindHandler } from './handler.ts';
import type { HandlerRegistry } from './types.ts';

export function createRegistry(handlers: ReadonlyArray<KindHandler<WorkerKind>>): HandlerRegistry {
  const registry = {} as { -readonly [K in WorkerKind]?: KindHandler<K> };
  // A mapped write of a union kind collapses to never. The slot is this handler's kind.
  const slots = registry as Partial<Record<WorkerKind, KindHandler<WorkerKind>>>;
  for (const handler of handlers) {
    if (isPresent(slots[handler.kind]))
      throw new Error(`Duplicate handler for kind "${handler.kind}"`);
    slots[handler.kind] = handler;
  }
  return registry;
}
