import type { SecretSource } from '../secret-source.ts';

export interface CliRunnerOptions {
  apiKey: SecretSource;
  /** Parent of per-run directories. Created when missing. */
  scratchRoot: string;
  /** Source of PATH and SYSTEMROOT for the child. */
  hostEnv: NodeJS.ProcessEnv;
}
