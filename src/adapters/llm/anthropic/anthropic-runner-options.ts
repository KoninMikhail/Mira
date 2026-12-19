import type { SecretSource } from '../secret-source.ts';

export interface AnthropicRunnerOptions {
  apiKey: SecretSource;
  baseUrl?: string;
  fetch?: typeof fetch;
}
