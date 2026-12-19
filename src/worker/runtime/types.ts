import type { WorkerKind } from '../../contracts/worker/index.ts';
import type { KindHandler } from './handler.ts';

export type HandlerRegistry = { readonly [K in WorkerKind]?: KindHandler<K> };
