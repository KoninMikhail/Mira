import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ContractError } from '../../contracts/worker/codec.ts';
import type { FailureClass, FailureCode } from '../../contracts/worker/results.ts';
import { LlmError, type LlmErrorCode, WorkspaceError } from '../ports/index.ts';
import { classifyError } from './classify-error.ts';
import { HandlerFailure } from './handler.ts';

function classified(
  error: unknown,
  deadlineExpired: boolean,
): { class: FailureClass; code: FailureCode } {
  const failure = classifyError(error, { deadlineExpired });
  return { class: failure.class, code: failure.code };
}

test('deadlineExpired wins over the underlying error', () => {
  assert.deepEqual(classifyError(new LlmError('network', 'x'), { deadlineExpired: true }), {
    class: 'deadline',
    code: 'timeout',
    message: 'deadline passed during execution',
  });
});

test('HandlerFailure keeps its class, code, and message', () => {
  const error = new HandlerFailure({
    class: 'permanent',
    code: 'output',
    message: 'empty description',
  });
  assert.deepEqual(classifyError(error, { deadlineExpired: false }), {
    class: 'permanent',
    code: 'output',
    message: 'empty description',
  });
});

test('ContractError is an invalid command', () => {
  assert.deepEqual(classified(new ContractError('malformed', 'bad', 'model'), false), {
    class: 'invalid-command',
    code: 'invalid',
  });
});

test('WorkspaceError missing-sha is stale input', () => {
  assert.deepEqual(classified(new WorkspaceError('missing-sha', 'gone'), false), {
    class: 'stale-input',
    code: 'checkout',
  });
});

test('WorkspaceError aborted is a deadline', () => {
  assert.deepEqual(classified(new WorkspaceError('aborted', 'x'), false), {
    class: 'deadline',
    code: 'timeout',
  });
});

test('WorkspaceError checkout is transient', () => {
  assert.deepEqual(classified(new WorkspaceError('checkout', 'x'), false), {
    class: 'transient',
    code: 'checkout',
  });
});

const LLM_ROWS = [
  ['auth', 'permanent', 'auth'],
  ['model', 'permanent', 'model'],
  ['network', 'transient', 'network'],
  ['timeout', 'transient', 'timeout'],
  ['rate-limit', 'transient', 'rate-limit'],
  ['output', 'transient', 'output'],
  ['refused', 'permanent', 'output'],
  ['truncated', 'permanent', 'output'],
  ['aborted', 'deadline', 'timeout'],
  ['internal', 'transient', 'internal'],
] as const satisfies ReadonlyArray<readonly [LlmErrorCode, FailureClass, FailureCode]>;

for (const [code, failureClass, failureCode] of LLM_ROWS)
  test(`LlmError ${code} maps to ${failureClass}/${failureCode}`, () => {
    assert.deepEqual(classified(new LlmError(code, 'x'), false), {
      class: failureClass,
      code: failureCode,
    });
  });

test('an auth-shaped Error is permanent/auth', () => {
  assert.deepEqual(classified(new Error('LLM rejected api key: status code 401'), false), {
    class: 'permanent',
    code: 'auth',
  });
});

test('an unknown-model Error is permanent/model', () => {
  assert.deepEqual(classified(new Error('unknown model gpt-x'), false), {
    class: 'permanent',
    code: 'model',
  });
});

test('a connection Error is transient/network', () => {
  assert.deepEqual(classified(new Error('connect ECONNREFUSED 10.0.0.1:443'), false), {
    class: 'transient',
    code: 'network',
  });
});

test('an unclassified Error is transient/output', () => {
  assert.deepEqual(classified(new Error('could not parse'), false), {
    class: 'transient',
    code: 'output',
  });
});

test('a non-Error value is transient/internal and uses its string', () => {
  assert.deepEqual(classifyError('boom', { deadlineExpired: false }), {
    class: 'transient',
    code: 'internal',
    message: 'boom',
  });
});
