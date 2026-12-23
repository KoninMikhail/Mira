/** Assistant dispatch: every chat and description request goes to the worker. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { IncomingMrNote } from '../assistant/index.ts';
import { createAssistantDispatch } from './assistant-dispatch.ts';
import { dispatchHarness } from './dispatch-harness.ts';
import { createDispatcher } from './dispatcher.ts';
import type { RecordedLog } from './recording-logger.ts';
import { HEAD_SHA } from './sample-head-sha.ts';
import { samplePolicy } from './sample-policy.ts';

const thread = [{ role: 'mira' as const, body: 'Finding text' }];

const note: IncomingMrNote = {
  projectId: 'group/app',
  mrIid: 42,
  headSha: 'a'.repeat(40),
  body: 'Why?',
  action: 'create',
  system: false,
  noteId: 8,
  discussionId: 'd1',
  author: 'bob',
};

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

function sender(harness = dispatchHarness()) {
  return {
    harness,
    send: createAssistantDispatch({
      dispatcher: createDispatcher(harness.deps),
      logger: harness.logger,
      clock: harness.clock,
    }),
  };
}

void test('a thread reply is dispatched', async () => {
  const { harness, send } = sender();
  const policy = samplePolicy();
  assert.equal(
    await send({ note, channel: 'thread', thread, discussionId: 'd1', policy }),
    'dispatched',
  );

  const command = harness.bus.published[0];
  assert.equal(command?.kind, 'reply');
  assert.equal(command?.commandId, 'reply:group/app:42:note:8');
  assert.deepEqual(command?.payload, {
    channel: 'thread',
    discussionId: 'd1',
    question: { role: 'user', author: 'bob', body: 'Why?' },
    thread,
  });
  const row = await harness.ledger.get('reply:group/app:42:note:8');
  assert.ok(row);
  assert.deepEqual(row.meta, { noteId: 8, discussionId: 'd1' });
});

void test('a fix check targets the current diff even when the note webhook is stale', async () => {
  const { harness, send } = sender();
  const stale = { ...note, headSha: 'f'.repeat(40), body: '@mira check my fix' };
  assert.notEqual(stale.headSha, HEAD_SHA);
  await send({
    note: stale,
    channel: 'thread',
    thread,
    discussionId: 'd1',
    policy: samplePolicy(),
  });
  assert.equal(harness.bus.published.length, 1);
  assert.equal(harness.bus.published[0]?.kind, 'reply');
  assert.equal(harness.bus.published[0]?.target.headSha, HEAD_SHA);
});

void test('a root reply omits a missing author and discussion', async () => {
  const { harness, send } = sender();
  const bare: IncomingMrNote = {
    projectId: note.projectId,
    mrIid: note.mrIid,
    headSha: note.headSha,
    body: note.body,
    action: note.action,
    system: note.system,
    noteId: 8,
  };

  assert.equal(
    await send({
      note: bare,
      channel: 'root',
      thread: [],
      discussionId: undefined,
      policy: samplePolicy(),
    }),
    'dispatched',
  );
  assert.deepEqual(harness.bus.published[0]?.payload, {
    channel: 'root',
    question: { role: 'user', body: 'Why?' },
    thread: [],
  });
  const row = await harness.ledger.get('reply:group/app:42:note:8');
  assert.ok(row);
  assert.deepEqual(row.meta, { noteId: 8 });
});

void test('rewrite-description publishes a describe command', async () => {
  const { harness, send } = sender();
  assert.equal(
    await send({
      note,
      channel: 'rewrite-description',
      thread,
      discussionId: 'd1',
      policy: samplePolicy(),
    }),
    'dispatched',
  );
  const command = harness.bus.published[0];
  assert.equal(command?.kind, 'describe');
  assert.equal(command?.commandId, 'describe:group/app:42:note:8');
  assert.deepEqual(command?.payload, {
    request: { role: 'user', author: 'bob', body: 'Why?' },
    thread,
  });
});

void test('a note without an id is keyed by the clock', async () => {
  const { harness, send } = sender();
  const { noteId: _noteId, ...untimed } = note;
  void _noteId;

  assert.equal(
    await send({
      note: untimed,
      channel: 'root',
      thread: [],
      discussionId: undefined,
      policy: samplePolicy(),
    }),
    'dispatched',
  );
  assert.equal(
    harness.bus.published[0]?.commandId,
    'reply:group/app:42:at:2026-01-01T00:00:00.000Z',
  );
});

void test('a duplicate note is dispatched once', async () => {
  const { harness, send } = sender();
  const input = {
    note,
    channel: 'thread' as const,
    thread,
    discussionId: 'd1' as const,
    policy: samplePolicy(),
  };
  assert.equal(await send(input), 'dispatched');
  assert.equal(await send(input), 'dispatched');
  assert.equal(harness.bus.published.length, 1);
});

void test('missing diff refs are skipped', async () => {
  const harness = dispatchHarness();
  harness.reader.diffRefs.clear();
  const { send } = sender(harness);
  assert.equal(
    await send({ note, channel: 'thread', thread, discussionId: 'd1', policy: samplePolicy() }),
    'skipped',
  );
  assert.deepEqual(harness.bus.published, []);
  const [entry] = logged(harness.logger.entries, 'warn', 'assistant.dispatch_skipped');
  assert.ok(entry);
  assert.deepEqual(entry.fields, { project_id: 'group/app', mr_iid: 42, kind: 'reply' });
});

void test('a failed bus still counts as dispatched', async () => {
  const harness = dispatchHarness();
  harness.bus.status = 'failed';
  const { send } = sender(harness);
  assert.equal(
    await send({ note, channel: 'thread', thread, discussionId: 'd1', policy: samplePolicy() }),
    'dispatched',
  );
  assert.equal(logged(harness.logger.entries, 'error', 'assistant.dispatch_failed').length, 1);
});

void test('a dispatch error is logged and still dispatched', async () => {
  const harness = dispatchHarness({
    selectRoute: () => {
      throw new Error('no model');
    },
  });
  const { send } = sender(harness);
  assert.equal(
    await send({ note, channel: 'thread', thread, discussionId: 'd1', policy: samplePolicy() }),
    'dispatched',
  );
  const [entry] = logged(harness.logger.entries, 'error', 'assistant.dispatch_failed');
  assert.ok(entry);
  assert.equal(entry.fields['message'], 'no model');
  assert.deepEqual(harness.bus.published, []);
});
