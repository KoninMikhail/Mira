/** Cursor SDK failures → LlmError. Detail is redacted and capped at 4000 characters. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  AgentBusyError,
  AuthenticationError,
  ConfigurationError,
  NetworkError,
  RateLimitError,
  RunLimitReachedError,
  UnknownAgentError,
} from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError } from '../../../worker/ports/llm.ts';
import type { CursorStopReason } from './cursor-stop-reason.ts';
import { toCursorLlmError } from './to-cursor-llm-error.ts';

const SECRET = 'sk-1';

interface ThrownCase {
  readonly name: string;
  readonly error: unknown;
  readonly stopReason: CursorStopReason | undefined;
  readonly code: LlmError['code'];
  readonly message: string;
  readonly status?: number;
}

const THROWN_CASES: readonly ThrownCase[] = [
  {
    name: 'authentication error keeps the status and redacts the key',
    error: new AuthenticationError('bad key sk-1', { status: 401 }),
    stopReason: undefined,
    code: 'auth',
    status: 401,
    message: 'LLM rejected api key: status code 401\nbad key ***',
  },
  {
    name: 'authentication error without a status omits the status line',
    error: new AuthenticationError('nope'),
    stopReason: undefined,
    code: 'auth',
    message: 'LLM rejected api key\nnope',
  },
  {
    name: 'rate limit keeps status 429',
    error: new RateLimitError('slow', { status: 429 }),
    stopReason: undefined,
    code: 'rate-limit',
    status: 429,
    message: 'LLM request failed: status code 429\nslow',
  },
  {
    name: 'run limit reached is truncated',
    error: new RunLimitReachedError('cap'),
    stopReason: undefined,
    code: 'truncated',
    message: 'LLM run limit reached\ncap',
  },
  {
    name: 'configuration error that names a model',
    error: new ConfigurationError('Unknown model foo', { status: 400 }),
    stopReason: undefined,
    code: 'model',
    status: 400,
    message: 'LLM model rejected: status code 400\nUnknown model foo',
  },
  {
    name: 'configuration error that does not name a model',
    error: new ConfigurationError('bad tool name'),
    stopReason: undefined,
    code: 'internal',
    message: 'LLM request rejected\nbad tool name',
  },
  {
    name: 'network error keeps status 503',
    error: new NetworkError('down', { status: 503 }),
    stopReason: undefined,
    code: 'network',
    status: 503,
    message: 'LLM request failed: status code 503\ndown',
  },
  {
    name: 'network error without a status',
    error: new NetworkError('reset'),
    stopReason: undefined,
    code: 'network',
    message: 'LLM request failed\nreset',
  },
  {
    name: 'unknown agent error is internal',
    error: new UnknownAgentError('weird', { status: 500 }),
    stopReason: undefined,
    code: 'internal',
    status: 500,
    message: 'LLM request failed: status code 500\nweird',
  },
  {
    name: 'agent busy error is internal',
    error: new AgentBusyError('busy'),
    stopReason: undefined,
    code: 'internal',
    message: 'LLM request failed\nbusy',
  },
  {
    name: 'plain Error is internal and redacted',
    error: new Error('plain sk-1'),
    stopReason: undefined,
    code: 'internal',
    message: 'plain ***',
  },
  {
    name: 'empty Error message becomes unknown error',
    error: new Error(''),
    stopReason: undefined,
    code: 'internal',
    message: 'unknown error',
  },
  {
    name: 'a thrown string is the message',
    error: 'thrown string',
    stopReason: undefined,
    code: 'internal',
    message: 'thrown string',
  },
  {
    name: 'abort wins over the underlying error',
    error: new NetworkError('down'),
    stopReason: 'aborted',
    code: 'aborted',
    message: 'LLM request aborted',
  },
  {
    name: 'deadline wins over the underlying error',
    error: new Error('x'),
    stopReason: 'timeout',
    code: 'timeout',
    message: 'LLM request timed out',
  },
];

for (const row of THROWN_CASES)
  test(row.name, () => {
    const mapped = toCursorLlmError(row.error, { secret: SECRET, stopReason: row.stopReason });
    assert.ok(mapped instanceof LlmError);
    assert.equal(mapped.code, row.code);
    assert.equal(mapped.message, row.message);
    if (isPresent(row.status)) {
      assert.equal(mapped.status, row.status);
      return;
    }
    assert.equal('status' in mapped, false);
  });

test('detail is capped at 4000 characters', () => {
  const mapped = toCursorLlmError(new Error('a'.repeat(5000)), {
    secret: SECRET,
    stopReason: undefined,
  });
  assert.equal(mapped.message.length, 4000);
});
