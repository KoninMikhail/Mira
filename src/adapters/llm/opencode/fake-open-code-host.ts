/** Test doubles for the OpenCode host. Production code never imports this file. */
import { isPresent } from '../../../shared/lib/guards/index.ts';
import { clientError } from './client-error.ts';
import type { FakeGenerateReply } from './fake-generate-reply.ts';
import type { OpenCodeHost } from './open-code-host.ts';
import type { OpenCodeTokens } from './open-code-tokens.ts';

const EMPTY_TOKENS: OpenCodeTokens = {
  input: 0,
  output: 0,
  reasoning: 0,
  cache: { read: 0, write: 0 },
};

function replyOf(reply: FakeGenerateReply): { text: string; tokens: OpenCodeTokens; cost: number } {
  return {
    text: reply.text ?? '',
    tokens: reply.tokens ?? EMPTY_TOKENS,
    cost: 0,
  };
}

function hangUntilAbort(signal: AbortSignal | undefined): Promise<never> {
  return new Promise((_resolve, reject) => {
    if (!isPresent(signal))
      return;
    if (signal.aborted) {
      reject(clientError('Transport'));
      return;
    }
    signal.addEventListener(
      'abort',
      () => {
        reject(clientError('Transport'));
      },
      { once: true },
    );
  });
}

function waitDelay(delayMs: number, signal: AbortSignal | undefined): Promise<void> {
  if (isPresent(signal) && signal.aborted)
    return Promise.reject(clientError('Transport'));
  return new Promise((resolve, reject) => {
    const onAbort = (): void => {
      clearTimeout(timer);
      reject(clientError('Transport'));
    };
    const timer = setTimeout(() => {
      if (isPresent(signal))
        signal.removeEventListener('abort', onAbort);
      resolve();
    }, delayMs);
    if (isPresent(signal))
      signal.addEventListener('abort', onAbort, { once: true });
  });
}

export class FakeOpenCodeHost implements OpenCodeHost {
  readonly createdSessions: Array<Parameters<OpenCodeHost['sessions']['create']>[0]> = [];
  readonly generateCalls: Array<{
    sessionID: string;
    prompt: string;
    signal: AbortSignal | undefined;
  }> = [];
  readonly interrupted: string[] = [];
  readonly removedSessions: string[] = [];
  readonly credentials: Array<{
    id: string;
    integrationID: string;
    key: string;
    activate: boolean;
    label: string;
  }> = [];
  readonly removedCredentials: string[] = [];
  closeCount = 0;

  readonly sessions: OpenCodeHost['sessions'];
  readonly credential: OpenCodeHost['credential'];

  #replies: FakeGenerateReply[];
  #sessionCount = 0;
  #credentialCount = 0;

  constructor(replies: FakeGenerateReply[]) {
    this.#replies = [...replies];
    this.sessions = {
      create: (input) => {
        this.createdSessions.push(input);
        this.#sessionCount += 1;
        return Promise.resolve({ id: `ses-${String(this.#sessionCount)}` });
      },
      generate: (input, requestOptions) => {
        this.generateCalls.push({
          sessionID: input.sessionID,
          prompt: input.prompt,
          signal: requestOptions?.signal,
        });
        const reply = this.#replies.shift();
        if (!isPresent(reply))
          return Promise.reject(new Error('FakeOpenCodeHost: no reply left'));
        if (isPresent(reply.error))
          return Promise.reject(reply.error);
        if (reply.hang === true)
          return hangUntilAbort(requestOptions?.signal);
        if (isPresent(reply.delayMs))
          return waitDelay(reply.delayMs, requestOptions?.signal).then(() => replyOf(reply));
        return Promise.resolve(replyOf(reply));
      },
      interrupt: (input) => {
        this.interrupted.push(input.sessionID);
        return Promise.resolve({ interrupted: true });
      },
      remove: (input) => {
        this.removedSessions.push(input.sessionID);
        return Promise.resolve();
      },
    };
    this.credential = {
      create: (input) => {
        this.#credentialCount += 1;
        const id = `cred-${String(this.#credentialCount)}`;
        this.credentials.push({
          id,
          integrationID: input.integrationID,
          key: input.value.key,
          activate: input.activate,
          label: input.label,
        });
        return Promise.resolve({ id });
      },
      remove: (input) => {
        this.removedCredentials.push(input.credentialID);
        return Promise.resolve();
      },
    };
  }

  close(): Promise<void> {
    this.closeCount += 1;
    return Promise.resolve();
  }
}
