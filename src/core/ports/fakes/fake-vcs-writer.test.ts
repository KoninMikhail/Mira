import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeVcsWriter } from './fake-vcs-writer.ts';

void test('FakeVcsWriter: creates, lists, and updates notes', async () => {
  const writer = new FakeVcsWriter();
  const created = await writer.createNote('group/app', 7, 'summary body');
  assert.equal(created.id, 1);

  const notes = await writer.listNotes('group/app', 7);
  assert.equal(notes.length, 1);
  assert.equal(notes[0]?.body, 'summary body');

  await writer.updateNote('group/app', 7, created.id, 'edited body');
  const after = await writer.listNotes('group/app', 7);
  assert.equal(after[0]?.body, 'edited body');
});

void test('FakeVcsWriter: creates and resolves discussions', async () => {
  const writer = new FakeVcsWriter();
  const position = {
    baseSha: 'base',
    startSha: 'start',
    headSha: 'head',
    newPath: 'src/a.ts',
    newLine: 12,
  };
  const discussion = await writer.createDiscussion('group/app', 7, 'inline finding', position);
  assert.equal(discussion.resolved, false);
  assert.deepEqual(writer.positions.get(discussion.id), position);

  await writer.resolveDiscussion('group/app', 7, discussion.id, true);
  const [stored] = await writer.listDiscussions('group/app', 7);
  assert.equal(stored?.resolved, true);

  const fetched = await writer.getDiscussion('group/app', 7, discussion.id);
  assert.equal(fetched.id, discussion.id);
  const reply = await writer.addDiscussionNote('group/app', 7, discussion.id, 'follow-up');
  assert.equal(reply.body, 'follow-up');
  const after = await writer.getDiscussion('group/app', 7, discussion.id);
  assert.equal(after.notes.length, 2);
  await assert.rejects(() => writer.getDiscussion('group/app', 7, 'missing'), /not found/);
});

void test('FakeVcsWriter: records MR description updates', async () => {
  const writer = new FakeVcsWriter();
  await writer.updateMrDescription('group/app', 7, '## What\n\nShip the thing.');
  assert.deepEqual(writer.mrDescriptions, [
    { projectId: 'group/app', mrIid: 7, description: '## What\n\nShip the thing.' },
  ]);
});

void test('FakeVcsWriter: records approve and unapprove', async () => {
  const writer = new FakeVcsWriter();
  await writer.approveMr('group/app', 7, 'sha-a');
  await writer.unapproveMr('group/app', 7);
  assert.deepEqual(writer.approvals, [
    { action: 'approve', projectId: 'group/app', mrIid: 7, sha: 'sha-a' },
    { action: 'unapprove', projectId: 'group/app', mrIid: 7 },
  ]);
});
