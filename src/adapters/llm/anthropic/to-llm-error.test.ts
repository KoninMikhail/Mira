/** Anthropic SDK error → LlmError. Status text is redacted and capped; abort wins. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import Anthropic from '@anthropic-ai/sdk';

import { LlmError } from '../../../worker/ports/llm.ts';
import { KeyReadError } from './key-read-error.ts';
import { toLlmError } from './to-llm-error.ts';

const SECRET = 'sk-ant-1';

function http(status: number, message: string, type = 'api_error') {
  return Anthropic.APIError.generate(
    status,
    { type: 'error', error: { type, message } },
    undefined,
    new Headers(),
  );
}

function map(error: unknown, aborted = false): LlmError {
  const mapped = toLlmError(error, { secret: SECRET, aborted });
  assert.ok(mapped instanceof LlmError);
  assert.equal(mapped.name, 'LlmError');
  return mapped;
}

const ROWS: ReadonlyArray<{
  id: number;
  input: unknown;
  aborted?: boolean;
  code: LlmError['code'];
  status: number | 'absent';
  startsWith: string;
}> = [
  {
    id: 1,
    input: http(401, 'invalid x-api-key', 'authentication_error'),
    code: 'auth',
    status: 401,
    startsWith: 'LLM rejected api key: status code 401',
  },
  {
    id: 2,
    input: http(403, 'forbidden', 'permission_error'),
    code: 'auth',
    status: 403,
    startsWith: 'LLM rejected api key: status code 403',
  },
  {
    id: 3,
    input: http(402, 'credit balance too low', 'billing_error'),
    code: 'auth',
    status: 402,
    startsWith: 'LLM request failed: status code 402',
  },
  {
    id: 4,
    input: http(404, 'model: claude-x', 'not_found_error'),
    code: 'model',
    status: 404,
    startsWith: 'LLM request failed: status code 404',
  },
  {
    id: 5,
    input: http(408, 'timeout', 'timeout_error'),
    code: 'timeout',
    status: 408,
    startsWith: 'LLM request failed: status code 408',
  },
  {
    id: 6,
    input: http(429, 'slow down', 'rate_limit_error'),
    code: 'rate-limit',
    status: 429,
    startsWith: 'LLM request failed: status code 429',
  },
  {
    id: 7,
    input: http(500, 'oops'),
    code: 'network',
    status: 500,
    startsWith: 'LLM request failed: status code 500',
  },
  {
    id: 8,
    input: http(529, 'overloaded', 'overloaded_error'),
    code: 'network',
    status: 529,
    startsWith: 'LLM request failed: status code 529',
  },
  {
    id: 9,
    input: http(400, 'unknown model foo', 'invalid_request_error'),
    code: 'model',
    status: 400,
    startsWith: 'LLM request failed: status code 400',
  },
  {
    id: 10,
    input: http(400, 'messages: field required', 'invalid_request_error'),
    code: 'output',
    status: 400,
    startsWith: 'LLM request failed: status code 400',
  },
  {
    id: 11,
    input: http(413, 'request too large', 'invalid_request_error'),
    code: 'output',
    status: 413,
    startsWith: 'LLM request failed: status code 413',
  },
  {
    id: 12,
    input: new Anthropic.APIUserAbortError(),
    code: 'aborted',
    status: 'absent',
    startsWith: 'LLM request aborted',
  },
  {
    id: 13,
    input: http(500, 'oops'),
    aborted: true,
    code: 'aborted',
    status: 'absent',
    startsWith: 'LLM request aborted',
  },
  {
    id: 14,
    input: new Anthropic.APIConnectionTimeoutError(),
    code: 'timeout',
    status: 'absent',
    startsWith: 'LLM request timed out',
  },
  {
    id: 15,
    input: new Anthropic.APIConnectionError({
      message: 'Connection to a.test failed: ECONNRESET',
    }),
    code: 'network',
    status: 'absent',
    startsWith: 'LLM connection failed: Connection to a.test failed: ECONNRESET',
  },
  {
    id: 16,
    input: new Anthropic.AnthropicError('The apiKey function failed: K is empty', {
      cause: new KeyReadError('K is empty'),
    }),
    code: 'auth',
    status: 'absent',
    startsWith: 'LLM api key unavailable: K is empty',
  },
  {
    id: 17,
    input: new Anthropic.AnthropicError(
      'Streaming is required for operations that may take longer than 10 minutes.',
    ),
    code: 'internal',
    status: 'absent',
    startsWith: 'Streaming is required',
  },
  {
    id: 18,
    input: new Error('weird'),
    code: 'internal',
    status: 'absent',
    startsWith: 'weird',
  },
];

for (const row of ROWS)
  test(`row ${String(row.id)} maps to ${row.code}`, () => {
    const mapped = map(row.input, row.aborted ?? false);
    assert.equal(mapped.code, row.code);
    assert.equal(mapped.message.startsWith(row.startsWith), true);
    if (row.status === 'absent')
      assert.equal('status' in mapped, false);
    else
      assert.equal(mapped.status, row.status);
  });

test('row 1 message is the status prefix plus the SDK detail', () => {
  const mapped = map(http(401, 'invalid x-api-key', 'authentication_error'));
  assert.equal(
    mapped.message,
    'LLM rejected api key: status code 401\n401 invalid x-api-key (type: authentication_error)',
  );
});

test('row 20 redacts the api key in the detail', () => {
  const mapped = map(http(500, 'leaked sk-ant-1'));
  assert.equal(mapped.message.includes('sk-ant-1'), false);
  assert.equal(mapped.message.includes('***'), true);
});

test('row 21 caps the detail at 4000 characters', () => {
  const mapped = map(http(500, 'x'.repeat(5000)));
  assert.equal(
    mapped.message.length <= 'LLM request failed: status code 500\n'.length + 4000,
    true,
  );
});
