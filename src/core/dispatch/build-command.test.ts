/** Pure command builder: core inputs become a validated worker command. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ContractError } from '../../contracts/worker/index.ts';
import { buildCommand, type CommandInputs } from './build-command.ts';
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

void test('buildCommand maps an MR context onto a review command', () => {
  assert.deepEqual(buildCommand(reviewInput()), {
    schemaVersion: 2,
    kind: 'review',
    commandId,
    attempt: 1,
    issuedAt: '2026-01-01T00:00:00.000Z',
    deadlineAt: '2026-01-01T00:15:00.000Z',
    route: 'default',
    model: 'gpt-test',
    target: { projectId: 'group/app', projectPath: 'group/app', mrIid: 42, headSha },
    repo: {
      httpUrl,
      diffRefs: sampleDiffRefs(),
      sourceBranch: 'feature/x',
      targetBranch: 'main',
    },
    mr: {
      title: 'Add parser',
      description: 'Adds a parser.',
      changedFiles: [{ path: 'src/parser.ts', isBinary: false, isNew: true, isDeleted: false }],
    },
    policy: {
      locale: 'en',
      strictness: 'balanced',
      ignoredGlobs: ['**/*.lock'],
      maxFindings: 50,
    },
    payload: { trigger: 'push', mode: 'standard' },
  });
});

void test('buildCommand copies policy arrays so later edits do not leak in', () => {
  const policy = samplePolicy();
  const command = buildCommand(reviewInput({ policy }));
  policy.ignoredGlobs.push('**/*.tmp');
  assert.deepEqual(command.policy.ignoredGlobs, ['**/*.lock']);
});

void test('buildCommand rejects a head SHA that differs from the diff refs', () => {
  assert.throws(
    () => buildCommand(reviewInput({ headSha: 'd'.repeat(40) })),
    (error: unknown) => {
      assert.ok(error instanceof ContractError);
      assert.equal(error.path, 'repo.diffRefs.headSha');
      return true;
    },
  );
});

void test('buildCommand rejects a route that fails the route pattern', () => {
  assert.throws(
    () => buildCommand(reviewInput({ route: 'Bad Route' })),
    (error: unknown) => {
      assert.ok(error instanceof ContractError);
      assert.equal(error.path, 'route');
      return true;
    },
  );
});
