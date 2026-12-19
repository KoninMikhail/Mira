import type { WorkerConfig } from '../../config/worker.ts';
import type { LlmRunner } from '../../worker/ports/index.ts';
import { ENGINE_FACTORIES } from './engine-factories.ts';

export function createLlmRunner(config: WorkerConfig, env?: NodeJS.ProcessEnv): LlmRunner {
  return ENGINE_FACTORIES[config.engine](config, env);
}
