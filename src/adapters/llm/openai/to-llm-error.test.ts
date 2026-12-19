/** SDK error → LlmError. Status text is redacted and capped; abort wins. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import OpenAI, { type APIError } from 'openai';

import { LlmError } from '../../../worker/ports/llm.ts';
import { toLlmError } from './to-llm-error.ts';

const SECRET = 'sk-123';

function sdkStatus(status: number, message: string): APIError {
  return OpenAI.APIError.generate(status, { error: { message } }, message, new Headers());
}

function mapStatus(status: number, message: string, secret = ''): LlmError {
  const mapped = toLlmError(sdkStatus(status, message), { secret, aborted: false });
  assert.ok(mapped instanceof LlmError);
  assert.equal(mapped.name, 'LlmError');
  return mapped;
}

const STATUS_CASES = [
  {
    status: 401,
    message: 'bad key',
    code: 'auth',
    prefix: 'LLM rejected api key: status code 401',
  },
  {
    status: 403,
    message: 'forbidden',
    code: 'auth',
    prefix: 'LLM rejected api key: status code 403',
  },
  {
    status: 404,
    message: 'missing',
    code: 'model',
    prefix: 'LLM request failed: status code 404',
  },
  {
    status: 400,
    message: 'unknown model foo',
    code: 'model',
    prefix: 'LLM request failed: status code 400',
  },
  {
    status: 429,
    message: 'slow down',
    code: 'rate-limit',
    prefix: 'LLM request failed: status code 429',
  },
  {
    status: 500,
    message: 'down',
    code: 'network',
    prefix: 'LLM request failed: status code 500',
  },
  {
    status: 422,
    message: 'unprocessable',
    code: 'output',
    prefix: 'LLM request failed: status code 422',
  },
] as const;

for (const row of STATUS_CASES)
  test(`maps HTTP ${String(row.status)} (${row.message}) to ${row.code}`, () => {
    const mapped = mapStatus(row.status, row.message);
    assert.equal(mapped.code, row.code);
    assert.equal(mapped.status, row.status);
    assert.equal(mapped.message.startsWith(`${row.prefix}\n`), true);
    assert.equal(mapped.message.includes(row.message), true);
  });

test('a blank status body omits the detail line', () => {
  const error = sdkStatus(422, 'kept');
  Object.defineProperty(error, 'message', { value: '   ' });
  const mapped = toLlmError(error, { secret: '', aborted: false });
  assert.equal(mapped.code, 'output');
  assert.equal(mapped.status, 422);
  assert.equal(mapped.message, 'LLM request failed: status code 422');
});

test('an aborted caller wins over the SDK error', () => {
  const mapped = toLlmError(sdkStatus(500, SECRET), { secret: SECRET, aborted: true });
  assert.equal(mapped.code, 'aborted');
  assert.equal(mapped.status, undefined);
  assert.equal(mapped.message, 'LLM request aborted');
  assert.equal(mapped.message.includes(SECRET), false);
});

test('APIUserAbortError is aborted', () => {
  const mapped = toLlmError(new OpenAI.APIUserAbortError(), { secret: '', aborted: false });
  assert.equal(mapped.code, 'aborted');
  assert.equal(mapped.status, undefined);
  assert.equal(mapped.message, 'LLM request aborted');
});

test('APIConnectionTimeoutError is a timeout', () => {
  const mapped = toLlmError(new OpenAI.APIConnectionTimeoutError(), {
    secret: '',
    aborted: false,
  });
  assert.equal(mapped.code, 'timeout');
  assert.equal(mapped.status, undefined);
  assert.equal(mapped.message, 'LLM request timed out');
});

test('APIConnectionError is a network failure', () => {
  const mapped = toLlmError(new OpenAI.APIConnectionError({ message: 'ECONNRESET' }), {
    secret: '',
    aborted: false,
  });
  assert.equal(mapped.code, 'network');
  assert.equal(mapped.status, undefined);
  assert.equal(mapped.message, 'LLM connection failed: ECONNRESET');
});

test('a plain Error is internal', () => {
  const mapped = toLlmError(new Error('weird'), { secret: '', aborted: false });
  assert.equal(mapped.code, 'internal');
  assert.equal(mapped.status, undefined);
  assert.equal(mapped.message, 'weird');
});

test('status text drops the current secret', () => {
  const mapped = mapStatus(500, `server ${SECRET} down`, SECRET);
  assert.equal(mapped.code, 'network');
  assert.equal(mapped.message.includes(SECRET), false);
  assert.equal(mapped.message.includes('***'), true);
});

test('status detail is capped at 4000 characters plus the prefix', () => {
  const prefix = 'LLM request failed: status code 500';
  const mapped = mapStatus(500, 'x'.repeat(5000));
  assert.equal(mapped.message.startsWith(`${prefix}\n`), true);
  const detail = mapped.message.slice(prefix.length + 1);
  assert.equal(detail.length, 4000);
  assert.equal(mapped.message.length, prefix.length + 1 + 4000);
});
