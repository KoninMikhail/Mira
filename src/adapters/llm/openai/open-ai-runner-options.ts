import type { SecretSource } from '../secret-source.ts';

export interface OpenAiRunnerOptions {
  baseUrl: string;
  apiKey: SecretSource;
  fetch?: typeof fetch;
}
