import type { SecretSource } from '../secret-source.ts';
import type { CursorAgentFactory } from './cursor-agent-factory.ts';

export interface CursorRunnerOptions {
  apiKey: SecretSource;
  stateRoot: string;
  createAgent?: CursorAgentFactory;
  disposeStores?: () => Promise<void>;
  maxFileBytes?: number;
}
