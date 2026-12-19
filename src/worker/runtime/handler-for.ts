import type { WorkerKind } from '../../contracts/worker/index.ts';
import type { KindHandler } from './handler.ts';
import type { HandlerRegistry } from './types.ts';

export function handlerFor<K extends WorkerKind>(
  registry: HandlerRegistry,
  kind: K,
): KindHandler<K> | undefined {
  // Mapped lookup widens to a union; the key selects KindHandler<K>.
  return registry[kind] as KindHandler<K> | undefined;
}
