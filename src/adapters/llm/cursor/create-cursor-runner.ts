/**
 * One local Cursor agent per `LlmTask`. The checkout is a read-only filesystem;
 * `local.cwd` is only a throwaway state directory for that run.
 */
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';

import {
  Agent,
  type AgentOptions,
  emptyFs,
  JsonlLocalAgentStore,
  type RunResult,
  type SDKJsonValue,
  type SendOptions,
  type TokenUsage as SdkTokenUsage,
} from '@cursor/sdk';

import type { TokenUsage } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type LlmOutcome,
  type LlmRunner,
  type LlmTask,
} from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import type { SecretSource } from '../secret-source.ts';
import { CHECKOUT_FS_MAX_FILE_BYTES } from './checkout-fs-max-file-bytes.ts';
import { createCheckoutFs } from './create-checkout-fs.ts';
import type { CursorAgentFactory } from './cursor-agent-factory.ts';
import type { CursorAgentHandle } from './cursor-agent-handle.ts';
import { CURSOR_READ_TOOLS } from './cursor-read-tools.ts';
import type { CursorRunHandle } from './cursor-run-handle.ts';
import type { CursorRunnerOptions } from './cursor-runner-options.ts';
import type { CursorStopReason } from './cursor-stop-reason.ts';
import { runErrorToLlmError } from './run-error-to-llm-error.ts';
import { toCursorLlmError } from './to-cursor-llm-error.ts';

const require = createRequire(import.meta.url);
const SDK_VERSION = readSdkVersion();

const CAPABILITIES = { workspace: true, jsonSchema: true, tools: false } as const;

const MAX_TIMER_DELAY_MS = 2_147_483_647;

const CURSOR_READ_TOOL_NAMES = CURSOR_READ_TOOLS as readonly ['read', 'grep', 'glob', 'ls'];

export function createCursorRunner(options: CursorRunnerOptions): LlmRunner {
  const createAgent: CursorAgentFactory =
    options.createAgent ?? ((agentOptions) => Agent.create(agentOptions));
  const disposeStores = options.disposeStores ?? (() => Agent.disposeLocalStores());
  const maxFileBytes = options.maxFileBytes ?? CHECKOUT_FS_MAX_FILE_BYTES;
  let prepared: Promise<void> | undefined;

  return {
    name: 'cursor',
    version: SDK_VERSION,
    capabilities: CAPABILITIES,
    async run(task: LlmTask): Promise<LlmOutcome> {
      if (task.signal.aborted)
        throw new LlmError('aborted', 'LLM request aborted');
      if (task.messages.some((message) => message.role === 'assistant'))
        throw new LlmError('internal', 'cursor adapter does not support assistant messages');
      const key = readKey(options.apiKey);
      const prompt = task.messages.map((message) => message.content).join('\n\n');

      let stopReason: CursorStopReason | undefined;
      let runHandle: CursorRunHandle | undefined;
      let rejectStopped: (error: LlmError) => void = () => {};
      const stopped = new Promise<never>((_resolve, reject) => {
        rejectStopped = reject;
      });
      stopped.catch(() => {});

      const stop = (reason: CursorStopReason): void => {
        if (isPresent(stopReason))
          return;
        stopReason = reason;
        void runHandle?.cancel().catch(() => {});
        rejectStopped(
          reason === 'aborted'
            ? new LlmError('aborted', 'LLM request aborted')
            : new LlmError('timeout', 'LLM request timed out'),
        );
      };

      const onAbort = (): void => {
        stop('aborted');
      };
      task.signal.addEventListener('abort', onAbort, { once: true });
      if (task.signal.aborted)
        stop('aborted');
      const timer = setTimeout(() => {
        stop('timeout');
      }, deadlineDelay(task.deadlineAt));

      let agent: CursorAgentHandle | undefined;
      let runDir: string | undefined;
      try {
        prepared ??= rm(options.stateRoot, { recursive: true, force: true }).then(async () => {
          await mkdir(options.stateRoot, { recursive: true });
        });
        await prepared;
        runDir = await mkdtemp(path.join(options.stateRoot, 'run-'));

        const workspaceDir = task.workspaceDir;
        const agentOptions: AgentOptions = {
          apiKey: key,
          model: { id: task.model },
          tools: isPresent(workspaceDir)
            ? [...CURSOR_READ_TOOL_NAMES]
            : [],
          local: {
            cwd: runDir,
            store: new JsonlLocalAgentStore(path.join(runDir, 'store')),
            fs: isPresent(workspaceDir)
              ? createCheckoutFs(workspaceDir, { maxFileBytes })
              : emptyFs(),
            settingSources: [],
            enableAgentRetries: false,
          },
        };

        agent = await raceStop(
          createAgent(agentOptions),
          stopped,
          () => stopReason,
          (late) => {
            try {
              late.close();
            } catch {
              // A late agent is discarded. Cleanup must not mask the stop error.
            }
          },
        );
        if (isPresent(stopReason))
          await stopped;

        runHandle = await raceStop(
          agent.send(prompt, sendOptionsFor(task)),
          stopped,
          () => stopReason,
          (late) => {
            void late.cancel().catch(() => {});
          },
        );
        if (isPresent(stopReason)) {
          void runHandle.cancel().catch(() => {});
          await stopped;
        }

        const result = await Promise.race([runHandle.wait(), stopped]);
        return outcomeFor(result, key, stopReason);
      } catch (error: unknown) {
        if (error instanceof LlmError)
          throw error;
        throw toCursorLlmError(error, { secret: key, stopReason });
      } finally {
        clearTimeout(timer);
        task.signal.removeEventListener('abort', onAbort);
        if (isPresent(agent))
          try {
            agent.close();
          } catch {
            // Closing is best-effort. The state directory is still removed.
          }
        if (isPresent(runDir))
          await rm(runDir, { recursive: true, force: true }).catch(() => {});
      }
    },
    async close(): Promise<void> {
      await disposeStores();
    },
  };
}

function raceStop<T>(
  pending: Promise<T>,
  stopped: Promise<never>,
  stopReason: () => CursorStopReason | undefined,
  onLate: (value: T) => void,
): Promise<T> {
  void pending.then(
    (value) => {
      const reason = stopReason();
      if (isPresent(reason))
        onLate(value);
    },
    () => {},
  );
  return Promise.race([pending, stopped]);
}

function readKey(source: SecretSource): string {
  try {
    return source.read();
  } catch (error: unknown) {
    const message = error instanceof Error
      ? error.message
      : String(error);
    throw new LlmError('auth', `LLM api key is unavailable: ${redactSecrets(message, [])}`);
  }
}

function deadlineDelay(deadlineAt: Date): number {
  return Math.min(Math.max(deadlineAt.getTime() - Date.now(), 1), MAX_TIMER_DELAY_MS);
}

function sendOptionsFor(task: LlmTask): SendOptions {
  const schema = task.output.type === 'json'
    ? task.output.schema
    : undefined;
  if (!isPresent(schema) || schema['type'] !== 'object')
    return {};
  return { outputSchema: schema as Record<string, SDKJsonValue> };
}

function outcomeFor(
  result: RunResult,
  secret: string,
  stopReason: CursorStopReason | undefined,
): LlmOutcome {
  switch (result.status) {
    case 'finished': {
      return finishedOutcome(result);
    }
    case 'cancelled': {
      throw cancellationError(stopReason);
    }
    case 'error': {
      throw runErrorToLlmError(result.error, secret);
    }
    default: {
      return unexpectedStatus(result.status);
    }
  }
}

function finishedOutcome(result: RunResult): LlmOutcome {
  const text = isPresent(result.structuredOutput)
    ? JSON.stringify(result.structuredOutput)
    : (result.result ?? '');
  const usage = mapUsage(result.usage);
  if (!isPresent(usage))
    return { text };
  return { text, usage };
}

function cancellationError(stopReason: CursorStopReason | undefined): LlmError {
  if (stopReason === 'timeout')
    return new LlmError('timeout', 'LLM request timed out');
  if (stopReason === 'aborted')
    return new LlmError('aborted', 'LLM request aborted');
  return new LlmError('aborted', 'LLM run was cancelled');
}

function unexpectedStatus(status: never): never {
  throw new LlmError('internal', `unexpected cursor run status: ${String(status)}`);
}

function mapUsage(usage: SdkTokenUsage | undefined): TokenUsage | undefined {
  if (!isPresent(usage))
    return undefined;
  return {
    inputTokens: usage.inputTokens,
    outputTokens: usage.outputTokens,
    totalTokens: usage.totalTokens,
    ...(usage.cacheReadTokens > 0
      ? { cacheReadTokens: usage.cacheReadTokens }
      : {}),
    ...(usage.cacheWriteTokens > 0
      ? { cacheWriteTokens: usage.cacheWriteTokens }
      : {}),
    ...(isPresent(usage.reasoningTokens)
      ? { reasoningTokens: usage.reasoningTokens }
      : {}),
  };
}

function isVersionRecord(value: unknown): value is { version: unknown } {
  return typeof value === 'object' && value !== null && 'version' in value;
}

function readSdkVersion(): string {
  const packagePath = path.resolve(
    path.dirname(require.resolve('@cursor/sdk')),
    '..',
    '..',
    'package.json',
  );
  const parsed: unknown = JSON.parse(readFileSync(packagePath, 'utf8'));
  if (!isVersionRecord(parsed))
    return 'unknown';
  const version = parsed['version'];
  if (typeof version !== 'string' || version === '')
    return 'unknown';
  return version;
}
