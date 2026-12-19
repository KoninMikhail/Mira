import type { SecretSource } from '../secret-source.ts';
import type { OpenCodeHostFactory } from './open-code-host-factory.ts';

export interface OpenCodeRunnerOptions {
  provider: string;
  apiKey: SecretSource;
  createHost?: OpenCodeHostFactory;
  scratchRoot?: string;
}
