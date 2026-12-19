/** OpenCode SDK failures → LlmError. Detail is redacted and capped at 4000 characters. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import { LlmError } from '../../../worker/ports/llm.ts';
import { clientError } from './client-error.ts';
import { serviceUnavailable } from './service-unavailable.ts';
import { sessionNotFound } from './session-not-found.ts';
import { toOpenCodeLlmError } from './to-opencode-llm-error.ts';

const SECRETS = ['sk-oc-1'] as const;

interface MappedCase {
  readonly name: string;
  readonly input: unknown;
  readonly aborted: boolean;
  readonly code: LlmError['code'];
  readonly status?: number;
  readonly message: string;
  readonly exact: boolean;
  readonly keepsCause: boolean;
}

const CASES: readonly MappedCase[] = [
  {
    name: 'unauthorized service error is auth',
    input: serviceUnavailable('401 Unauthorized: invalid api key'),
    aborted: false,
    code: 'auth',
    message: 'LLM rejected api key\n401 Unauthorized',
    exact: false,
    keepsCause: true,
  },
  {
    name: 'incorrect api key is auth',
    input: serviceUnavailable('Incorrect API key provided'),
    aborted: false,
    code: 'auth',
    message: 'LLM rejected api key',
    exact: false,
    keepsCause: false,
  },
  {
    name: '429 is rate-limit',
    input: serviceUnavailable('429 Too Many Requests'),
    aborted: false,
    code: 'rate-limit',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'rate limit text is rate-limit',
    input: serviceUnavailable('Rate limit reached for requests'),
    aborted: false,
    code: 'rate-limit',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'model not found is model',
    input: serviceUnavailable('Model not found: anthropic/foo'),
    aborted: false,
    code: 'model',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'unknown model is model',
    input: serviceUnavailable('unknown model foo'),
    aborted: false,
    code: 'model',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: '500 is network',
    input: serviceUnavailable('500 Internal Server Error'),
    aborted: false,
    code: 'network',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'overloaded upstream is network',
    input: serviceUnavailable('upstream overloaded'),
    aborted: false,
    code: 'network',
    message: 'LLM request failed',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'timed out is timeout',
    input: serviceUnavailable('request timed out'),
    aborted: false,
    code: 'timeout',
    message: 'LLM request timed out',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'content policy is refused',
    input: serviceUnavailable('blocked by content policy'),
    aborted: false,
    code: 'refused',
    message: 'LLM refused the request',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'output limit is truncated',
    input: serviceUnavailable('answer cut off at the output limit'),
    aborted: false,
    code: 'truncated',
    message: 'LLM output truncated',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'unclassified service error is internal',
    input: serviceUnavailable('something odd'),
    aborted: false,
    code: 'internal',
    message: 'LLM request failed\nsomething odd',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'transport client error is network',
    input: clientError('Transport'),
    aborted: false,
    code: 'network',
    message: 'opencode transport failed',
    exact: false,
    keepsCause: true,
  },
  {
    name: 'unexpected 502 is network',
    input: clientError('UnexpectedStatus', 502),
    aborted: false,
    code: 'network',
    status: 502,
    message: 'LLM request failed: status code 502',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'unexpected 404 is internal',
    input: clientError('UnexpectedStatus', 404),
    aborted: false,
    code: 'internal',
    status: 404,
    message: 'LLM request failed: status code 404',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'unexpected status without a code is internal',
    input: clientError('UnexpectedStatus'),
    aborted: false,
    code: 'internal',
    message: 'LLM request failed: status code unknown',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'missing session is internal',
    input: sessionNotFound(),
    aborted: false,
    code: 'internal',
    message: 'opencode session not found',
    exact: false,
    keepsCause: false,
  },
  {
    name: 'an aborted run wins over the provider message',
    input: serviceUnavailable('401'),
    aborted: true,
    code: 'aborted',
    message: 'LLM request aborted',
    exact: true,
    keepsCause: false,
  },
  {
    name: 'a plain Error keeps its message',
    input: new Error('weird'),
    aborted: false,
    code: 'internal',
    message: 'weird',
    exact: true,
    keepsCause: true,
  },
  {
    name: 'a thrown string is the message',
    input: 'plain string',
    aborted: false,
    code: 'internal',
    message: 'plain string',
    exact: true,
    keepsCause: false,
  },
];

for (const row of CASES)
  test(row.name, () => {
    const mapped = toOpenCodeLlmError(row.input, { secrets: SECRETS, aborted: row.aborted });
    assert.ok(mapped instanceof LlmError);
    assert.equal(mapped.code, row.code);
    if (row.exact)
      assert.equal(mapped.message, row.message);
    else
      assert.ok(mapped.message.startsWith(row.message), mapped.message);
    if (isPresent(row.status))
      assert.equal(mapped.status, row.status);
    else
      assert.equal(mapped.status, undefined);
    if (row.keepsCause)
      assert.equal(mapped.cause, row.input);
  });

test('an LlmError is returned unchanged', () => {
  const original = new LlmError('model', 'x');
  assert.equal(toOpenCodeLlmError(original, { secrets: SECRETS, aborted: false }), original);
});

test('a service error redacts the provider key', () => {
  const mapped = toOpenCodeLlmError(serviceUnavailable('500 leaked sk-oc-1 here'), {
    secrets: SECRETS,
    aborted: false,
  });
  assert.equal(mapped.message.includes('***'), true);
  assert.equal(mapped.message.includes('sk-oc-1'), false);
});

test('a service error detail is capped at 4000 characters', () => {
  const mapped = toOpenCodeLlmError(serviceUnavailable(`500 ${'a'.repeat(5000)}`), {
    secrets: SECRETS,
    aborted: false,
  });
  assert.ok(mapped.message.length <= 'LLM request failed'.length + 1 + 4000);
});
