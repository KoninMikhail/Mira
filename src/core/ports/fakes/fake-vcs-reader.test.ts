import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { MrContext } from '../vcs/index.ts';
import { FakeVcsReader } from './fake-vcs-reader.ts';

void test('FakeVcsReader: returns seeded MRs and rejects unknown ones', async () => {
  const mr: MrContext = {
    projectId: 'group/app',
    mrIid: 7,
    title: 'Add feature',
    description: 'body',
    sourceBranch: 'feature/x',
    targetBranch: 'main',
    headSha: 'sha-a',
    changedFiles: [],
  };
  const reader = new FakeVcsReader([mr]);

  assert.deepEqual(await reader.getMrContext('group/app', 7), mr);
  await assert.rejects(() => reader.getMrContext('group/app', 99), /not found/);
  assert.equal(reader.requested.length, 2);
});

function sampleMr(): MrContext {
  return {
    projectId: 'group/app',
    mrIid: 7,
    title: 'Add parser',
    description: 'Adds a parser.',
    sourceBranch: 'feature/x',
    targetBranch: 'main',
    headSha: 'a'.repeat(40),
    changedFiles: [],
  };
}

void test('FakeVcsReader: getDiffRefs is undefined when no refs were seeded', async () => {
  const reader = new FakeVcsReader([sampleMr()]);
  assert.equal(await reader.getDiffRefs('group/app', 7), undefined);
});

void test('FakeVcsReader: getDiffRefs returns the seeded refs and records the request', async () => {
  const reader = new FakeVcsReader([sampleMr()]);
  const refs = { baseSha: 'b'.repeat(40), startSha: 'c'.repeat(40), headSha: 'a'.repeat(40) };
  reader.diffRefs.set('group/app\u00007', refs);

  assert.deepEqual(await reader.getDiffRefs('group/app', 7), refs);
  assert.deepEqual(reader.requestedRefs, [{ projectId: 'group/app', mrIid: 7 }]);
});

void test('FakeVcsReader: getDiffRefs rejects when diffRefsFail is set', async () => {
  const reader = new FakeVcsReader([sampleMr()]);
  reader.diffRefsFail = new Error('boom');
  await assert.rejects(reader.getDiffRefs('group/app', 7), /boom/);
});
