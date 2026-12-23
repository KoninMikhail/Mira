/** Maps each worker engine to the runner that serves it. */
import path from 'node:path';

import { createAnthropicRunner } from '../../adapters/llm/anthropic/index.ts';
import { createCliRunner } from '../../adapters/llm/cli/index.ts';
import { createCursorRunner } from '../../adapters/llm/cursor/index.ts';
import { createOpenAiRunner } from '../../adapters/llm/openai/index.ts';
import { createOpenCodeRunner } from '../../adapters/llm/opencode/index.ts';
import type { SecretSource } from '../../adapters/llm/secret-source.ts';
import { secretFromEnv } from '../../adapters/llm/secret.ts';
import type { WorkerConfig, WorkerEngine } from '../../config/worker.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { LlmRunner } from '../../worker/ports/index.ts';

function requireOpenAiBaseUrl(config: WorkerConfig): string {
  const baseUrl = config.llmBaseUrl;
  if (isPresent(baseUrl))
    return baseUrl;
  throw new Error('WORKER_LLM_BASE_URL is required for engine openai');
}

function cliApiKey(name: string, env: NodeJS.ProcessEnv | undefined): SecretSource {
  const source = env ?? process.env;
  const hasDirect = isPresent(source[name]);
  const hasFile = isPresent(source[`${name}_FILE`]);
  if (hasDirect || hasFile)
    return secretFromEnv(name, source);
  return { read: () => '' };
}

type EngineFactory = (config: WorkerConfig, env: NodeJS.ProcessEnv | undefined) => LlmRunner;

export const ENGINE_FACTORIES: Readonly<Record<WorkerEngine, EngineFactory>> = {
  openai: (config, env) =>
    createOpenAiRunner({
      baseUrl: requireOpenAiBaseUrl(config),
      apiKey: secretFromEnv(config.llmKeyEnv, env),
    }),
  anthropic: (config, env) =>
    createAnthropicRunner({
      apiKey: secretFromEnv(config.llmKeyEnv, env),
      ...(isPresent(config.llmBaseUrl)
        ? { baseUrl: config.llmBaseUrl }
        : {}),
    }),
  cursor: (config, env) =>
    createCursorRunner({
      apiKey: secretFromEnv(config.llmKeyEnv, env),
      stateRoot: path.join(config.workspaceRoot, 'cursor-state'),
    }),
  cli: (config, env) =>
    createCliRunner({
      apiKey: cliApiKey(config.llmKeyEnv, env),
      scratchRoot: path.join(config.workspaceRoot, 'cli-runs'),
      hostEnv: env ?? process.env,
    }),
  opencode: (config, env) => {
    if (!isPresent(config.opencodeProvider))
      throw new Error('WORKER_OPENCODE_PROVIDER is required for engine opencode');
    return createOpenCodeRunner({
      provider: config.opencodeProvider,
      apiKey: secretFromEnv(config.llmKeyEnv, env),
    });
  },
};
