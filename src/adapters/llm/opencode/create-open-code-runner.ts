/**
 * One embedded OpenCode host per runner, one session per `run()`. The SDK
 * loads only when the default host factory starts the host.
 */
import { readFileSync } from 'node:fs';
import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type LlmOutcome,
  type LlmRunner,
  type LlmTask,
} from '../../../worker/ports/llm.ts';
import { redactSecrets } from '../redact.ts';
import { buildPrompt } from './build-prompt.ts';
import { createSdkHost } from './create-sdk-host.ts';
import { mapUsage } from './map-usage.ts';
import type { OpenCodeHost } from './open-code-host.ts';
import { OPENCODE_PERMISSIONS } from './open-code-permissions.ts';
import type { OpenCodeRunnerOptions } from './open-code-runner-options.ts';
import { toOpenCodeLlmError } from './to-opencode-llm-error.ts';

const DETAIL_MAX = 4000;
const OPENCODE_SDK_VERSION = readOpenCodeSdkVersion();

class HostStartError extends Error {
  constructor(cause: unknown) {
    super('opencode host failed to start', { cause });
    this.name = 'HostStartError';
  }
}

function readOpenCodeSdkVersion(): string {
  const packageUrl = new URL('../package.json', import.meta.resolve('@opencode/sdk'));
  const parsed: unknown = JSON.parse(readFileSync(packageUrl, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null)
    throw new Error('opencode sdk package.json is not an object');
  const version = (parsed as Record<string, unknown>)['version'];
  if (typeof version !== 'string' || version === '')
    throw new Error('opencode sdk version is missing');
  return version;
}

function detailOf(raw: string, secrets: readonly string[]): string {
  return redactSecrets(raw, secrets).trim().slice(0, DETAIL_MAX);
}

function compose(prefix: string, detail: string): string {
  if (detail === '')
    return prefix;
  return `${prefix}\n${detail}`;
}

function ignoreFailure(): void {}

function forgetSession(
  state: { host: OpenCodeHost } | undefined,
  session: { id: string } | undefined,
): void {
  if (!isPresent(state))
    return;
  if (!isPresent(session))
    return;
  void state.host.sessions.remove({ sessionID: session.id }).catch(ignoreFailure);
}

function raceAbort<T>(promise: Promise<T>, signal: AbortSignal, onAbort?: () => void): Promise<T> {
  promise.catch(ignoreFailure);
  if (signal.aborted) {
    onAbort?.();
    return Promise.reject(new LlmError('aborted', 'LLM request aborted'));
  }
  return new Promise((resolve, reject) => {
    const onAbortEvent = (): void => {
      onAbort?.();
      reject(new LlmError('aborted', 'LLM request aborted'));
    };
    signal.addEventListener('abort', onAbortEvent, { once: true });
    promise.then(
      (value) => {
        signal.removeEventListener('abort', onAbortEvent);
        resolve(value);
      },
      (error: unknown) => {
        signal.removeEventListener('abort', onAbortEvent);
        reject(error);
      },
    );
  });
}

function messageOf(error: unknown): string {
  if (error instanceof Error)
    return error.message;
  return String(error);
}

export function createOpenCodeRunner(options: OpenCodeRunnerOptions): LlmRunner {
  const createHost = options.createHost ?? createSdkHost;
  let hostPromise: Promise<{ host: OpenCodeHost; scratch: string }> | undefined;
  let closed = false;
  let credential: { key: string; id: string } | undefined;
  let credentialChain: Promise<void> = Promise.resolve();

  async function startHost(): Promise<{ host: OpenCodeHost; scratch: string }> {
    const scratch = await mkdtemp(join(options.scratchRoot ?? tmpdir(), 'mira-opencode-'));
    await mkdir(join(scratch, 'config'));
    await mkdir(join(scratch, 'empty'));
    try {
      const host = await createHost({ configDir: join(scratch, 'config') });
      return { host, scratch };
    } catch (error) {
      await rm(scratch, { recursive: true, force: true });
      throw error;
    }
  }

  function getHost(): Promise<{ host: OpenCodeHost; scratch: string }> {
    hostPromise ??= startHost().catch((error: unknown) => {
      hostPromise = undefined;
      throw new HostStartError(error);
    });
    return hostPromise;
  }

  function hostStartSecrets(keySoFar: string): string[] {
    const secrets: string[] = [];
    if (keySoFar !== '')
      secrets.push(keySoFar);
    try {
      const read = options.apiKey.read();
      if (read !== '' && !secrets.includes(read))
        secrets.push(read);
    } catch {
      // The key may not have been read yet. Ignore a read failure here.
    }
    return secrets;
  }

  function syncCredential(host: OpenCodeHost, key: string): Promise<void> {
    const next = credentialChain.then(async () => {
      if (credential?.key === key)
        return;
      const created = await host.credential.create({
        integrationID: options.provider,
        label: 'mira-worker',
        value: { type: 'key', key },
        activate: true,
      });
      const previous = credential;
      credential = { key, id: created.id };
      if (!isPresent(previous))
        return;
      await host.credential.remove({ credentialID: previous.id }).catch(ignoreFailure);
    });
    credentialChain = next.catch(ignoreFailure);
    return next;
  }

  async function run(task: LlmTask): Promise<LlmOutcome> {
    if (task.signal.aborted)
      throw new LlmError('aborted', 'request aborted before start');
    if (closed)
      throw new LlmError('internal', 'opencode runner is closed');

    let key = '';
    let session: { id: string } | undefined;
    let state: { host: OpenCodeHost; scratch: string } | undefined;
    try {
      state = await raceAbort(getHost(), task.signal);
      try {
        key = options.apiKey.read();
      } catch (error: unknown) {
        throw new LlmError(
          'auth',
          compose('LLM api key is unavailable', detailOf(messageOf(error), [])),
          { cause: error },
        );
      }
      await raceAbort(syncCredential(state.host, key), task.signal);
      const directory = task.workspaceDir ?? join(state.scratch, 'empty');
      session = await raceAbort(
        state.host.sessions.create(
          {
            title: 'mira-worker',
            location: { directory },
            model: { id: task.model, providerID: options.provider },
            permissions: OPENCODE_PERMISSIONS,
          },
          { signal: task.signal },
        ),
        task.signal,
      );
      const sessionID = session.id;
      const host = state.host;
      const result = await raceAbort(
        host.sessions.generate({ sessionID, prompt: buildPrompt(task) }, { signal: task.signal }),
        task.signal,
        () => {
          void host.sessions.interrupt({ sessionID }).catch(ignoreFailure);
        },
      );
      return { text: result.text, usage: mapUsage(result.tokens) };
    } catch (error: unknown) {
      if (error instanceof HostStartError)
        throw new LlmError(
          'internal',
          compose(
            'opencode host failed to start',
            detailOf(messageOf(error.cause), hostStartSecrets(key)),
          ),
          { cause: error.cause },
        );
      const secrets = key === ''
        ? []
        : [key];
      throw toOpenCodeLlmError(error, { secrets, aborted: task.signal.aborted });
    } finally {
      forgetSession(state, session);
    }
  }

  async function close(): Promise<void> {
    if (closed)
      return;
    closed = true;
    if (!isPresent(hostPromise))
      return;
    try {
      const started = await hostPromise;
      await started.host.close().catch(ignoreFailure);
      await rm(started.scratch, { recursive: true, force: true });
    } catch {
      // A failed start already removed the scratch directory.
    }
  }

  return {
    name: 'opencode',
    version: OPENCODE_SDK_VERSION,
    capabilities: { workspace: true, jsonSchema: false, tools: false },
    run,
    close,
  };
}
