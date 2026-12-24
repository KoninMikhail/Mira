/** Result handler: publish once, or retry with backoff. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  sampleDescribeCommand,
  sampleReplyCommand,
  sampleReviewCommand,
  sampleReviewResult,
} from '../../contracts/worker/fixtures.ts';
import type {
  DescribeCommand,
  ReplyCommand,
  ReviewCommand,
  ReviewResult,
  WorkerCommand,
  WorkerFailure,
  WorkerResult,
} from '../../contracts/worker/index.ts';
import type { DescribeOutput, ReplyOutput } from '../../contracts/worker/results.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { DESCRIPTION_UPDATED_REPLY } from '../assistant/index.ts';
import { REPLY_MARKER } from '../chatops/index.ts';
import type { RecordedLog } from '../dispatch/recording-logger.ts';
import { resultHarness } from '../dispatch/result-harness.ts';
import { sampleDiffRefs } from '../dispatch/sample-diff-refs.ts';
import { sampleReviewKey } from '../dispatch/sample-review-key.ts';
import { FakeVcsCiReader } from '../ports/fakes/index.ts';
import type { CommandMeta, CommandRecord } from '../ports/index.ts';
import { unavailableReviewResult } from '../unavailable-review.ts';
import type { ResultDisposition } from './handle-result.ts';

const t0 = new Date('2026-01-01T00:00:00.000Z');
const head = 'a'.repeat(40);
const key = sampleReviewKey();
const reviewCmd: ReviewCommand = { ...sampleReviewCommand(), commandId: 'r1' };
const describeCmd: DescribeCommand = { ...sampleDescribeCommand(), commandId: 'd1cmd' };
const replyCmd: ReplyCommand = { ...sampleReplyCommand(), commandId: 'reply1' };
const meta: CommandMeta = { reviewKey: key, trigger: 'push' };
const networkReset: WorkerFailure = { class: 'transient', code: 'network', message: 'reset' };

function succeededReview(): ReviewResult {
  const sample = sampleReviewResult();
  if (sample.outcome.status !== 'succeeded')
    throw new Error('sample review must succeed');
  return sample.outcome.output;
}

const review = succeededReview();

function resultBase(command: WorkerCommand) {
  return {
    schemaVersion: 2 as const,
    kind: command.kind,
    commandId: command.commandId,
    attempt: command.attempt,
    route: command.route,
    model: command.model,
    headSha: command.target.headSha,
    workerId: 'worker-1',
    startedAt: '2026-01-01T00:00:01.000Z',
    finishedAt: '2026-01-01T00:01:00.000Z',
    adapter: { name: 'none', version: '0' },
    harnessRevision: 'default@12345678',
  };
}

function ok(command: ReviewCommand, output: ReviewResult): WorkerResult;
function ok(command: DescribeCommand, output: DescribeOutput): WorkerResult;
function ok(command: ReplyCommand, output: ReplyOutput): WorkerResult;
function ok(
  command: WorkerCommand,
  output: ReviewResult | DescribeOutput | ReplyOutput,
): WorkerResult {
  const degradations: string[] = [];
  if (command.kind === 'review') {
    if (!('verdict' in output))
      throw new Error('expected a review result');
    return {
      ...resultBase(command),
      kind: 'review',
      outcome: { status: 'succeeded', degradations, output },
    };
  }
  if (command.kind === 'describe') {
    if (!('description' in output))
      throw new Error('expected a description');
    return {
      ...resultBase(command),
      kind: 'describe',
      outcome: { status: 'succeeded', degradations, output },
    };
  }
  if (!('body' in output))
    throw new Error('expected a reply body');
  return {
    ...resultBase(command),
    kind: 'reply',
    outcome: { status: 'succeeded', degradations, output },
  };
}

function fail(command: WorkerCommand, failure: WorkerFailure): WorkerResult {
  if (command.kind === 'review')
    return { ...resultBase(command), kind: 'review', outcome: { status: 'failed', failure } };
  if (command.kind === 'describe')
    return { ...resultBase(command), kind: 'describe', outcome: { status: 'failed', failure } };
  return { ...resultBase(command), kind: 'reply', outcome: { status: 'failed', failure } };
}

function logged(
  entries: readonly RecordedLog[],
  level: RecordedLog['level'],
  message: string,
): RecordedLog[] {
  return entries.filter((entry) => entry.level === level && entry.message === message);
}

async function seed(
  harness: ReturnType<typeof resultHarness>,
  command: WorkerCommand,
  commandMeta: CommandMeta,
): Promise<void> {
  await harness.ledger.insert(command, commandMeta, t0);
}

async function row(
  harness: ReturnType<typeof resultHarness>,
  commandId: string,
): Promise<CommandRecord> {
  const record = await harness.ledger.get(commandId);
  if (!isPresent(record))
    throw new Error(`missing ${commandId}`);
  return record;
}

function diffKey(): string {
  return `group/app\u0000${String(42)}`;
}

async function handleSeeded(
  command: WorkerCommand,
  commandMeta: CommandMeta,
  result: WorkerResult,
  harness = resultHarness(),
): Promise<{ harness: ReturnType<typeof resultHarness>; disposition: ResultDisposition }> {
  await seed(harness, command, commandMeta);
  const disposition = await harness.handler.handle(result);
  return { harness, disposition };
}

void test('an unknown command is logged and not published', async () => {
  const harness = resultHarness();
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'unknown');
  assert.deepEqual(harness.publisher.published, []);
  assert.equal(logged(harness.logger.entries, 'warn', 'result.unknown').length, 1);
});

void test('a terminal row is a duplicate and is not published again', async () => {
  const harness = resultHarness();
  await seed(harness, reviewCmd, meta);
  assert.equal(await harness.ledger.finish('r1', 1, 'succeeded', undefined, t0), true);
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'duplicate');
  assert.deepEqual(harness.publisher.published, []);
});

void test('a result for a different attempt is stale', async () => {
  const harness = resultHarness();
  await seed(harness, reviewCmd, meta);
  const disposition = await harness.handler.handle({ ...ok(reviewCmd, review), attempt: 2 });
  assert.equal(disposition, 'stale-attempt');
  assert.equal(logged(harness.logger.entries, 'info', 'result.stale_attempt').length, 1);
  assert.deepEqual(harness.publisher.published, []);
});

void test('a result that arrives during retry-wait is stale', async () => {
  const harness = resultHarness();
  await seed(harness, reviewCmd, meta);
  await harness.ledger.scheduleRetry('r1', 1, new Date(t0.getTime() + 15_000), networkReset, t0);
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'stale-attempt');
  assert.deepEqual(harness.publisher.published, []);
});

void test('a succeeded review is published once and then finished', async () => {
  const { harness, disposition } = await handleSeeded(reviewCmd, meta, ok(reviewCmd, review));
  assert.equal(disposition, 'published');
  assert.deepEqual(harness.publisher.published, [
    {
      job: { projectId: 'group/app', mrIid: 42, headSha: head },
      result: review,
      publication: { id: 'r1', automatic: true },
      freshSummary: false,
    },
  ]);
  assert.equal(await harness.store.seen(key), true);
  assert.equal((await row(harness, 'r1')).status, 'succeeded');
});

void test('an explicit review posts a fresh summary', async () => {
  const { harness, disposition } = await handleSeeded(
    reviewCmd,
    { ...meta, trigger: 'chatops' },
    ok(reviewCmd, review),
  );
  assert.equal(disposition, 'published');
  assert.equal(harness.publisher.published[0]?.freshSummary, true);
  assert.deepEqual(harness.publisher.published[0]?.publication, { id: 'r1', automatic: false });
});

void test('a review whose head moved is stale and unpublished', async () => {
  const harness = resultHarness();
  harness.reader.diffRefs.set(diffKey(), { ...sampleDiffRefs(), headSha: 'd'.repeat(40) });
  await seed(harness, reviewCmd, meta);
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'stale-head');
  assert.deepEqual(harness.publisher.published, []);
  assert.equal((await row(harness, 'r1')).status, 'stale');
});

void test('an automatic review is unpublished when the MR is closed', async () => {
  const ciReader = new FakeVcsCiReader();
  ciReader.snapshot = { state: 'closed', headSha: head, description: '', jobs: [] };
  const harness = resultHarness({ ciReader });
  await seed(harness, reviewCmd, meta);
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'stale-head');
  assert.deepEqual(harness.publisher.published, []);
  assert.equal((await row(harness, 'r1')).status, 'stale');
});

void test('an explicit review is published when the MR is closed or merged', async () => {
  for (const state of ['closed', 'merged'] as const) {
    const ciReader = new FakeVcsCiReader();
    ciReader.snapshot = { state, headSha: head, description: '', jobs: [] };
    const harness = resultHarness({ ciReader });
    await seed(harness, reviewCmd, { ...meta, trigger: 'chatops' });
    assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'published');
    assert.equal(harness.publisher.published.length, 1);
    assert.equal(harness.publisher.published[0]?.freshSummary, true);
    assert.equal((await row(harness, 'r1')).status, 'succeeded');
  }
});

void test('missing diff refs do not block publication', async () => {
  const harness = resultHarness();
  harness.reader.diffRefs.delete(diffKey());
  await seed(harness, reviewCmd, meta);
  assert.equal(await harness.handler.handle(ok(reviewCmd, review)), 'published');
  assert.equal(harness.publisher.published.length, 1);
});

void test('attempt 1 transient failure waits 15 seconds', async () => {
  const { harness, disposition } = await handleSeeded(
    reviewCmd,
    meta,
    fail(reviewCmd, networkReset),
  );
  assert.equal(disposition, 'retry-scheduled');
  const record = await row(harness, 'r1');
  assert.equal(record.status, 'retry-wait');
  assert.equal(record.dueAt, new Date(t0.getTime() + 15_000).toISOString());
  assert.deepEqual(harness.publisher.published, []);
});

void test('attempt 2 deadline failure waits 60 seconds', async () => {
  const command = { ...reviewCmd, attempt: 2 };
  const failure: WorkerFailure = { class: 'deadline', code: 'timeout', message: 'slow' };
  const { harness, disposition } = await handleSeeded(command, meta, fail(command, failure));
  assert.equal(disposition, 'retry-scheduled');
  const record = await row(harness, 'r1');
  assert.equal(record.status, 'retry-wait');
  assert.equal(record.dueAt, new Date(t0.getTime() + 60_000).toISOString());
});

void test('attempt 3 transient failure publishes an unavailable review', async () => {
  const command = { ...reviewCmd, attempt: 3 };
  const { harness, disposition } = await handleSeeded(command, meta, fail(command, networkReset));
  assert.equal(disposition, 'failed-published');
  assert.deepEqual(
    harness.publisher.published[0]?.result,
    unavailableReviewResult('Mira is down (network).\n\nDetail: reset\n\nFooter network.'),
  );
  assert.equal(await harness.store.seen(key), true);
  assert.equal((await row(harness, 'r1')).status, 'failed');
});

void test('a permanent auth failure publishes an auth unavailable review', async () => {
  const failure: WorkerFailure = { class: 'permanent', code: 'auth', message: '401' };
  const { harness, disposition } = await handleSeeded(reviewCmd, meta, fail(reviewCmd, failure));
  assert.equal(disposition, 'failed-published');
  assert.equal(
    harness.publisher.published[0]?.result.summary,
    'Mira is down (auth).\n\nDetail: 401\n\nFooter auth.',
  );
});

void test('an invalid command publishes an output unavailable review', async () => {
  const failure: WorkerFailure = { class: 'invalid-command', code: 'invalid', message: 'bad' };
  const { harness, disposition } = await handleSeeded(reviewCmd, meta, fail(reviewCmd, failure));
  assert.equal(disposition, 'failed-published');
  assert.equal(
    harness.publisher.published[0]?.result.summary,
    'Mira is down (output).\n\nDetail: bad\n\nFooter output.',
  );
});

void test('stale input finishes the row without publishing', async () => {
  const failure: WorkerFailure = { class: 'stale-input', code: 'checkout', message: 'gone' };
  const { harness, disposition } = await handleSeeded(reviewCmd, meta, fail(reviewCmd, failure));
  assert.equal(disposition, 'stale-head');
  assert.deepEqual(harness.publisher.published, []);
  assert.equal((await row(harness, 'r1')).status, 'stale');
});

void test('a rewritten description is saved and confirmed in the discussion', async () => {
  const { harness, disposition } = await handleSeeded(
    describeCmd,
    { noteId: 7, discussionId: 'd1' },
    ok(describeCmd, { description: 'New text' }),
  );
  assert.equal(disposition, 'published');
  assert.deepEqual(harness.writer.mrDescriptions, [
    { projectId: 'group/app', mrIid: 42, description: 'New text' },
  ]);
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(
    discussion.notes.map((note) => note.body),
    [`${REPLY_MARKER}\n\n${DESCRIPTION_UPDATED_REPLY}`],
  );
});

void test('author edits stop a rewrite and update the original status only once', async () => {
  const harness = resultHarness();
  harness.translator.setText('en', 'chatops', 'rewriteChanged', 'Kept the newer text.');
  const ack = await harness.writer.createNote('group/app', 42, 'Queued');
  await seed(harness, describeCmd, { ackNoteId: ack.id, discussionId: 'd1' });
  harness.reader.getMrDescription = async () => 'New context added by the author';
  const result = ok(describeCmd, { description: 'Model draft' });
  assert.equal(await harness.handler.handle(result), 'stale-description');
  assert.equal(await harness.handler.handle(result), 'duplicate');
  assert.equal((await row(harness, describeCmd.commandId)).status, 'stale');
  assert.deepEqual(harness.writer.mrDescriptions, []);
  assert.equal(ack.body, `${REPLY_MARKER}\n\nKept the newer text.`);
  assert.deepEqual((await harness.writer.getDiscussion('group/app', 42, 'd1')).notes, []);
});

void test('a draft missing an attachment leaves the description intact and warns in the thread', async () => {
  const harness = resultHarness();
  harness.translator.setText('en', 'chatops', 'rewriteIncomplete', 'Kept the attachment.');
  const description = '![Example](/uploads/abc/example.png)';
  const command = { ...describeCmd, mr: { ...describeCmd.mr, description } };
  harness.reader.getMrDescription = async () => description;
  await seed(harness, command, { discussionId: 'd1' });
  assert.equal(
    await harness.handler.handle(ok(command, { description: 'Text only' })),
    'failed-published',
  );
  assert.deepEqual(harness.writer.mrDescriptions, []);
  assert.equal((await row(harness, command.commandId)).status, 'failed');
  const thread = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.equal(thread.notes[0]?.body, `${REPLY_MARKER}\n\nKept the attachment.`);
});

void test('a failed description read never writes; redelivery after a PUT only confirms', async () => {
  const harness = resultHarness();
  await seed(harness, describeCmd, { discussionId: 'd1' });
  const result = ok(describeCmd, { description: 'Model draft' });
  harness.reader.getMrDescription = async () => {
    throw new Error('GitLab unavailable');
  };
  await assert.rejects(harness.handler.handle(result), /unavailable/);
  assert.deepEqual(harness.writer.mrDescriptions, []);
  assert.equal((await row(harness, describeCmd.commandId)).status, 'dispatched');
  harness.reader.getMrDescription = async () => 'Model draft';
  assert.equal(await harness.handler.handle(result), 'published');
  assert.deepEqual(harness.writer.mrDescriptions, []);
  const thread = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.equal(thread.notes[0]?.body, `${REPLY_MARKER}\n\n${DESCRIPTION_UPDATED_REPLY}`);
});

void test('a dry-run description rewrite logs and does not write', async () => {
  const harness = resultHarness({ publishReplies: false });
  await seed(harness, describeCmd, { noteId: 7, discussionId: 'd1' });
  assert.equal(
    await harness.handler.handle(ok(describeCmd, { description: 'New text' })),
    'published',
  );
  assert.deepEqual(harness.writer.mrDescriptions, []);
  assert.deepEqual(harness.reader.requested, []);
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(discussion.notes, []);
  const entries = logged(harness.logger.entries, 'info', 'assistant.rewrite_description.dry_run');
  assert.equal(entries[0]?.fields['description'], 'New text');
});

void test('a reply is posted into the discussion', async () => {
  const { harness, disposition } = await handleSeeded(
    replyCmd,
    { noteId: 8, discussionId: 'd1' },
    ok(replyCmd, { body: 'Because.' }),
  );
  assert.equal(disposition, 'published');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(
    discussion.notes.map((note) => note.body),
    [`${REPLY_MARKER}\n\nBecause.`],
  );
});

void test('a reply without a discussion is a root note', async () => {
  const { harness, disposition } = await handleSeeded(
    replyCmd,
    { noteId: 8 },
    ok(replyCmd, { body: 'Because.' }),
  );
  assert.equal(disposition, 'published');
  const notes = await harness.writer.listNotes('group/app', 42);
  assert.ok(notes.some((note) => note.body === `${REPLY_MARKER}\n\nBecause.`));
});

void test('a dry-run reply logs the body and does not post', async () => {
  const harness = resultHarness({ publishReplies: false });
  await seed(harness, replyCmd, { noteId: 8, discussionId: 'd1' });
  assert.equal(await harness.handler.handle(ok(replyCmd, { body: 'Because.' })), 'published');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(discussion.notes, []);
  const entries = logged(harness.logger.entries, 'info', 'assistant.reply.dry_run');
  assert.equal(entries[0]?.fields['body'], `${REPLY_MARKER}\n\nBecause.`);
});

void test('a permanent reply failure is logged and not posted', async () => {
  const failure: WorkerFailure = { class: 'permanent', code: 'auth', message: '401' };
  const harness = resultHarness({ publishReplies: false });
  await seed(harness, replyCmd, { noteId: 8, discussionId: 'd1' });
  assert.equal(await harness.handler.handle(fail(replyCmd, failure)), 'failed-logged');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(discussion.notes, []);
  assert.deepEqual(logged(harness.logger.entries, 'error', 'assistant.failed'), [
    {
      level: 'error',
      message: 'assistant.failed',
      fields: { command_id: 'reply1', kind: 'reply', code: 'auth', message: '401' },
    },
  ]);
});

void test('a live reply failure edits the status note', async () => {
  const failure: WorkerFailure = { class: 'permanent', code: 'rate-limit', message: '429' };
  const harness = resultHarness();
  const ack = await harness.writer.addDiscussionNote(
    'group/app',
    42,
    'd1',
    '<!-- mira:status -->\n\nqueued',
  );
  await seed(harness, replyCmd, { noteId: 8, discussionId: 'd1', ackNoteId: ack.id });
  assert.equal(await harness.handler.handle(fail(replyCmd, failure)), 'failed-published');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.equal(discussion.notes.length, 1);
  assert.match(discussion.notes[0]?.body ?? '', /Failed \(rate-limit\)/);
});

void test('a live reply replaces the status note', async () => {
  const harness = resultHarness();
  const ack = await harness.writer.addDiscussionNote(
    'group/app',
    42,
    'd1',
    '<!-- mira:status -->\n\nqueued',
  );
  await seed(harness, replyCmd, { noteId: 8, discussionId: 'd1', ackNoteId: ack.id });
  assert.equal(await harness.handler.handle(ok(replyCmd, { body: 'Because.' })), 'published');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.deepEqual(
    discussion.notes.map((note) => note.body),
    [`${REPLY_MARKER}\n\nBecause.`],
  );
});

void test('a reply is published even when the review head moved', async () => {
  const harness = resultHarness();
  harness.reader.diffRefs.set(diffKey(), { ...sampleDiffRefs(), headSha: 'd'.repeat(40) });
  await seed(harness, replyCmd, { noteId: 8, discussionId: 'd1' });
  assert.equal(await harness.handler.handle(ok(replyCmd, { body: 'Because.' })), 'published');
  const discussion = await harness.writer.getDiscussion('group/app', 42, 'd1');
  assert.equal(discussion.notes.length, 1);
});

void test('a publisher error leaves the row dispatched', async () => {
  const harness = resultHarness({
    publisher: {
      publish() {
        return Promise.reject(new Error('gitlab down'));
      },
    },
  });
  await seed(harness, reviewCmd, meta);
  await assert.rejects(() => harness.handler.handle(ok(reviewCmd, review)), /gitlab down/);
  assert.equal((await row(harness, 'r1')).status, 'dispatched');
});

void test('a succeeded review logs the harness revision', async () => {
  const result = ok(reviewCmd, review);
  result.model = 'gpt-test';
  result.harnessRevision = 'default@12345678';
  const { harness, disposition } = await handleSeeded(reviewCmd, meta, result);
  assert.equal(disposition, 'published');
  assert.deepEqual(logged(harness.logger.entries, 'info', 'review.harness'), [
    {
      level: 'info',
      message: 'review.harness',
      fields: {
        command_id: reviewCmd.commandId,
        model: 'gpt-test',
        harness_revision: 'default@12345678',
      },
    },
  ]);
  assert.equal(harness.logger.entries.filter((entry) => entry.level === 'warn').length, 0);
});

void test('expire at attempt 1 schedules a retry for a lost result', async () => {
  const harness = resultHarness();
  await seed(harness, reviewCmd, meta);
  const record = await row(harness, 'r1');
  assert.equal(await harness.handler.expire(record), 'retry-scheduled');
  const updated = await row(harness, 'r1');
  assert.equal(updated.status, 'retry-wait');
  assert.deepEqual(updated.lastFailure, {
    class: 'deadline',
    code: 'timeout',
    message: 'no worker result before the deadline',
  });
});

void test('expire at attempt 3 publishes an unavailable review and expires the row', async () => {
  const harness = resultHarness();
  await seed(harness, { ...reviewCmd, attempt: 3 }, meta);
  const record = await row(harness, 'r1');
  assert.equal(await harness.handler.expire(record), 'failed-published');
  assert.equal((await row(harness, 'r1')).status, 'expired');
  assert.equal(
    harness.publisher.published[0]?.result.summary,
    'Mira is down (network).\n\nDetail: no worker result before the deadline\n\nFooter network.',
  );
});
