/** Pure command builder: core inputs become a validated worker command. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCommand, type CommandInputs } from './build-command.ts';
import { retryCommand } from './retry-command.ts';
import { sampleDiffRefs } from './sample-diff-refs.ts';
import { sampleMrContext } from './sample-mr-context.ts';
import { samplePolicy } from './sample-policy.ts';

const now = new Date('2026-01-01T00:00:00.000Z');
const httpUrl = 'https://gitlab.example.com/group/app.git';
const headSha = 'a'.repeat(40);
const commandId = `review:group/app:42:${headSha}:review.v5`;

function reviewInput(overrides: Partial<CommandInputs<'review'>> = {}): CommandInputs<'review'> {
  return {
    kind: 'review',
    commandId,
    attempt: 1,
    now,
    deadlineMs: 900_000,
    route: 'default',
    model: 'gpt-test',
    headSha,
    mr: sampleMrContext(),
    diffRefs: sampleDiffRefs(),
    httpUrl,
    policy: samplePolicy(),
    maxFindings: 50,
    payload: { trigger: 'push', mode: 'standard' },
    ...overrides,
  };
}

void test('retryCommand bumps the attempt and dates without mutating the input', () => {
  const command = buildCommand(reviewInput());
  const before = structuredClone(command);
  const retried = retryCommand(command, new Date('2026-01-01T00:20:00.000Z'), 900_000);
  assert.deepEqual(command, before);
  assert.deepEqual(retried, {
    ...before,
    attempt: 2,
    issuedAt: '2026-01-01T00:20:00.000Z',
    deadlineAt: '2026-01-01T00:35:00.000Z',
  });
});
