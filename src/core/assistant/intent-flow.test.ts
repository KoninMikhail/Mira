/** Note → dispatcher → ledger → intent result → effect, without GitLab or a real model. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleReviewResult } from '../../contracts/worker/fixtures.ts';
import type { ChatIntent, IntentDecision } from '../../contracts/worker/index.ts';
import { findingMarker } from '../chatops/index.ts';
import { dispatchHarness } from '../dispatch/dispatch-harness.ts';
import { createAssistantDispatch, createDispatcher } from '../dispatch/index.ts';
import { resultHarness } from '../dispatch/result-harness.ts';
import type { ReviewJob } from '../domain/index.ts';
import { createResultHandler } from '../orchestrator/index.ts';
import { FakeIgnoreStore, FakeVcsCiReader } from '../ports/fakes/index.ts';
import type { IntentExample, IntentMemory, IntentProposal, IntentTurn } from '../ports/index.ts';
import { handleIntentResult, handleMrNote, type HandleMrNoteDeps } from './index.ts';

function setup() {
  const { deps, writer, translator, ledger, clock, logger } = resultHarness();
  const { bus, deps: dispatch } = dispatchHarness({ ledger });
  const jobs: ReviewJob[] = [];
  const ciReader = new FakeVcsCiReader();
  const ignoreStore = new FakeIgnoreStore();
  const rows: IntentExample[] = [];
  const turns = new Map<
    string,
    { id: number; head: string; proposal?: IntentProposal; expires?: Date }
  >();
  const key = (turn: IntentTurn) =>
    JSON.stringify([turn.projectId, turn.mrIid, turn.discussionId, turn.author]);
  const memory: IntentMemory = {
    async advance(turn, now) {
      const old = turns.get(key(turn));
      if (old && old.id >= turn.noteId)
        return 'duplicate';
      turns.set(key(turn), { id: turn.noteId, head: turn.headSha });
      const valid = old?.expires && old.expires > now && old.head === turn.headSha;
      return valid
        ? old.proposal
        : undefined;
    },
    async propose(turn, proposal, expires) {
      const current = turns.get(key(turn));
      if (current?.id !== turn.noteId || current.proposal)
        return false;
      Object.assign(current, { proposal, expires });
      return true;
    },
    async examples() {
      return rows;
    },
    async feedback(_project, proposal, accepted) {
      assert.ok(proposal.phrase);
      rows.push({
        phrase: proposal.phrase,
        intent: proposal.intent,
        confirmed: Number(accepted),
        rejected: Number(!accepted),
      });
    },
  };
  for (const item of [
    'routing',
    'confirm',
    'ask.review',
    'ask.describe',
    'ask.ignore',
    'expired',
    'cancelled',
    'learned',
    'clarify',
    'findingOnly',
    'rejected',
  ])
    translator.setText('en', 'chatops', `intent.${item}`, item);
  for (const kind of ['review', 'reply', 'rewrite'])
    translator.setList('en', 'chatops', `queued.${kind}`, [kind]);
  translator.setList('en', 'chatops', 'ignore', ['hidden']);
  translator.setText('en', 'chatops', 'discussionUnavailable', 'Discussion unavailable');
  translator.setText('en', 'publisher', 'readiness.ci.red', 'Required check failed');
  translator.setText('en', 'publisher', 'readiness.progress', '{{passed}}/{{total}}');
  translator.setText('en', 'publisher', 'readiness.warnings', 'Optional: {{warnings}}');
  const chat: HandleMrNoteDeps = {
    ...deps,
    writer,
    translator,
    logger,
    ciReader,
    ignoreStore,
    intentMemory: memory,
    botUsername: 'mira',
    now: () => clock.now(),
    commandLedger: ledger,
    resolveModel: () => 'model',
    reviewStatus: { listReviews: async () => [] },
    enqueueReview: async (job) => jobs.push(job),
    assistantDispatch: createAssistantDispatch({
      dispatcher: createDispatcher(dispatch),
      clock,
      logger,
    }),
  };
  const handler = createResultHandler({
    ...deps,
    onIntent: (record, output) => handleIntentResult(record, output, chat),
  });
  const notes = async () => (await writer.getDiscussion('group/app', 42, 'd1')).notes;
  const send = (body: string, noteId: number, author = 'bob', headSha = 'a'.repeat(40)) =>
    handleMrNote(
      {
        projectId: 'group/app',
        mrIid: 42,
        headSha,
        discussionId: 'd1',
        noteId,
        body,
        author,
        action: 'create',
        system: false,
      },
      chat,
    );
  async function decide(intent: ChatIntent, mode: IntentDecision['mode'] = 'run') {
    const command = bus.published.at(-1);
    assert.ok(command && command.kind === 'reply' && command.payload.routing);
    return handler.handle({
      ...sampleReviewResult(),
      commandId: command.commandId,
      kind: 'reply',
      outcome: {
        status: 'succeeded',
        degradations: [],
        output: { body: 'Answer', decision: { intent, mode } },
      },
    });
  }
  return { send, decide, notes, jobs, rows, ignoreStore, bus, ciReader, chat };
}

test('a failed lookup bypasses intent routing and a redelivery cannot post twice', async () => {
  const { chat, send, bus, notes, jobs } = setup();
  const read = chat.writer.getDiscussion.bind(chat.writer);
  chat.writer.getDiscussion = async () => {
    throw new Error('unavailable');
  };
  await send('@mira предложи своё исправление', 5905);
  chat.writer.getDiscussion = read;
  await send('@mira предложи своё исправление', 5905);

  assert.deepEqual(jobs, []);
  assert.deepEqual(bus.published, []);
  const replies = await notes();
  assert.equal(replies.length, 1);
  assert.match(replies[0]?.body ?? '', /Discussion unavailable/);
});

test('confirm once, route a paraphrase locally, then invalidate on correction', async () => {
  const { send, decide, notes, jobs, rows, bus } = setup();
  await send('@mira глянь пакет ещё раз', 10);
  await decide('review', 'ask');
  assert.equal(rows.length, 0);
  assert.equal(jobs.length, 0);
  assert.equal((await notes()).length, 1);
  assert.match((await notes())[0]?.body ?? '', /ask.review confirm/);
  await send('@mira да', 11, 'alice');
  assert.equal(jobs.length, 0);
  await send('@mira да', 12);
  await send('@mira да', 12);
  assert.equal(jobs.length, 1);
  assert.equal(rows[0]?.confirmed, 1);
  await send('@mira посмотри пакет снова', 13);
  assert.equal(jobs.length, 2);
  assert.equal(bus.published.length, 1);
  await send('@mira неверно', 14);
  await send('@mira глянь пакет ещё раз', 15);
  assert.equal(bus.published.length, 2);
  await decide('review');
  assert.equal(jobs.length, 2);
});

test('learned mute still requires a fresh confirmation on the same actual bot finding', async () => {
  const { send, decide, notes, ignoreStore, bus, chat } = setup();
  const fingerprint = 'ab'.repeat(32);
  const finding = await chat.writer.addDiscussionNote(
    'group/app',
    42,
    'd1',
    findingMarker(fingerprint),
  );
  finding.author = 'mira';
  const muted = () => ignoreStore.ignored('group/app', 42);
  await send('@mira скрой этот шум', 10);
  await decide('ignore');
  assert.match((await notes()).at(-1)?.body ?? '', /ask.ignore confirm/);
  assert.equal((await muted()).size, 0);
  await send('@mira да', 11);
  assert.ok((await muted()).has(fingerprint));
  await ignoreStore.unignore('group/app', 42, fingerprint);
  await send('@mira скрой этот шум', 12);
  assert.equal(bus.published.length, 1);
  assert.equal((await muted()).size, 0);
  await send('@mira да', 13, 'bob', 'next');
  assert.equal((await muted()).size, 0);
});

test('a pasted finding marker cannot target a mute; a refusal cannot launch a review', async () => {
  const { send, decide, notes, jobs, chat } = setup();
  const pasted = await chat.writer.addDiscussionNote(
    'group/app',
    42,
    'd1',
    findingMarker('deadbeef'),
  );
  pasted.author = 'alice';
  await send('@mira ignore this', 10);
  await decide('ignore');
  assert.match((await notes()).at(-1)?.body ?? '', /findingOnly/);
  await send('@mira не проверяй всё заново', 11);
  await decide('full_review');
  assert.match((await notes()).at(-1)?.body ?? '', /clarify/);
  assert.equal(jobs.length, 0);
});

test('a clear rewrite reuses the note, never claims it is done and does not teach itself', async () => {
  const { send, decide, bus, rows, notes } = setup();
  await send('@mira причеши шапку для релиза', 10);
  await decide('describe');
  assert.deepEqual(
    bus.published.map((c) => c.kind),
    ['reply', 'describe'],
  );
  assert.equal(rows.length, 0);
  assert.equal((await notes()).length, 1);
  assert.match((await notes())[0]?.body ?? '', /rewrite/);
});

test('cancellation, expiration and a later explicit shortcut invalidate the question', async () => {
  for (const reason of ['cancel', 'expire', 'shortcut']) {
    const { send, decide, chat, jobs, rows } = setup();
    await send('@mira глянь пакет ещё раз', 10);
    await decide('review', 'ask');
    if (reason === 'cancel')
      await send('@mira нет', 11);
    if (reason === 'expire') {
      const now = chat.now();
      chat.now = () => new Date(now.getTime() + 601_000);
    }
    if (reason === 'shortcut')
      await send('@mira review --full', 11);
    await send('@mira да', 12);
    assert.equal(jobs.length, reason === 'shortcut'
      ? 1
      : 0);
    if (reason === 'shortcut')
      assert.equal(jobs[0]?.full, true);
    assert.equal(
      rows.some((row) => row.confirmed > 0),
      false,
    );
  }
});

test('a normal yes continues conversation and cannot teach a classifier label', async () => {
  const { send, decide, bus, rows, notes } = setup();
  await send('@mira почему это риск именно здесь?', 10);
  await decide('explain');
  assert.match((await notes())[0]?.body ?? '', /Answer/);
  await send('@mira да', 11);
  assert.equal(rows.length, 0);
  const command = bus.published.at(-1);
  assert.equal(command?.kind, 'reply');
  assert.equal(command.payload.routing, undefined);
});

test('unaddressed messages, classic commands and dry runs cannot trigger a model-selected action', async () => {
  const { send, bus, chat, rows, jobs } = setup();
  await send('кто ещё посмотрит?', 10);
  await send('> @mira посмотри изменения', 11);
  await send('@mira review', 12);
  assert.equal(bus.published.length, 0);
  assert.equal(jobs.length, 1);
  chat.publishReplies = false;
  await send('@mira причеши шапку', 13);
  const command = bus.published[0];
  assert.equal(command?.kind, 'reply');
  assert.equal(command.payload.routing, undefined);
  assert.equal(rows.length, 0);
});

test('pipeline status reads actual jobs, without traces or another review', async () => {
  const { send, bus, ciReader, notes, jobs } = setup();
  const job = { id: 1, name: 'tests', when: 'on_success', allowFailure: false, status: 'failed' };
  ciReader.snapshot = {
    description: '',
    jobs: [job, { ...job, id: 2, name: 'optional', allowFailure: true }],
  };
  await send('@mira что упало?', 10);
  assert.equal(bus.published.length, 0);
  const body = (await notes()).at(-1)?.body ?? '';
  assert.match(body, /Required check failed.*0\/1.*tests.*Optional: 1/s);
  assert.doesNotMatch(body, /`optional`/);
  assert.equal(ciReader.tracesRequested.length, 0);
  assert.equal(jobs.length, 0);
});

test('a built-in rewrite goes straight to describe; a typo needs consent', async () => {
  const { send, bus, notes, rows, chat } = setup();
  const routes: string[] = [];
  chat.onIntentRoute = (source) => routes.push(source);
  await send('@mira причеши шапку', 10);
  assert.deepEqual(
    bus.published.map((c) => c.kind),
    ['describe'],
  );
  assert.equal(rows.length, 0);
  await send('@mira причеши шапук', 11);
  assert.match((await notes()).at(-1)?.body ?? '', /ask.describe confirm/);
  assert.equal(bus.published.length, 1);
  await send('@mira да', 12);
  assert.deepEqual(
    bus.published.map((c) => c.kind),
    ['describe', 'describe'],
  );
  assert.deepEqual(routes, ['dictionary', 'typo']);
});

test('a local interpretation can be learned, then disputed without dictionary fallback', async () => {
  const { send, chat, bus, jobs, notes } = setup();
  const routes: string[] = [];
  const feedback: string[] = [];
  chat.onIntentRoute = (source) => routes.push(source);
  chat.onIntentFeedback = (outcome) => feedback.push(outcome);
  await send('@mira глянь еще раз', 10);
  assert.match((await notes()).at(-1)?.body ?? '', /ask.review confirm/);
  assert.equal(jobs.length, 0);
  await send('@mira да', 11);
  await send('@mira посмотри снова', 12);
  assert.equal(jobs.length, 2);
  assert.equal(bus.published.length, 0);
  await send('@mira неверно', 13);
  await send('@mira глянь ещё раз', 14);
  const command = bus.published.at(-1);
  assert.equal(command?.kind, 'reply');
  assert.ok(command.payload.routing);
  assert.deepEqual(routes, ['dictionary', 'project', 'classifier']);
  assert.deepEqual(feedback, ['accepted', 'rejected']);
});

test('under a finding, a follow-up goes to the assistant once and mute still asks', async () => {
  const { send, bus, jobs, chat, notes, ignoreStore } = setup();
  const fingerprint = 'cd'.repeat(32);
  const finding = await chat.writer.addDiscussionNote(
    'group/app',
    42,
    'd1',
    findingMarker(fingerprint),
  );
  finding.author = 'mira';
  await send('@mira глянь ещё раз', 10);
  assert.equal(jobs.length, 0);
  assert.equal(bus.published.length, 1);
  const command = bus.published[0];
  assert.equal(command?.kind, 'reply');
  assert.equal(command.payload.routing, undefined);
  await send('@mira скрой замечание', 11);
  assert.match((await notes()).at(-1)?.body ?? '', /ask.ignore confirm/);
  assert.equal((await ignoreStore.ignored('group/app', 42)).size, 0);
  await send('@mira да', 12);
  assert.ok((await ignoreStore.ignored('group/app', 42)).has(fingerprint));
  assert.equal(bus.published.length, 1);
});

test('an explicit scope launches full review without routing; rejection protects a mixed request', async () => {
  const { send, jobs, bus, decide } = setup();
  await send('@mira проверь весь мр', 10);
  assert.equal(jobs[0]?.full, true);
  assert.equal(bus.published.length, 0);
  await send('@mira не запускай ревью, просто объясни', 11);
  await decide('review');
  assert.equal(jobs.length, 1);
});

test('an embedded mention cannot start an action, contact the worker or confirm a pending turn', async () => {
  const { send, bus, jobs, notes } = setup();
  await send('Для примера напиши @mira review', 10);
  await send('Я ему сказал: @mira причеши шапку', 11);
  await send('If needed, type:\n@mira проверь весь мр', 12);
  assert.equal((await notes()).length, 0);
  await send('@mira глянь еще раз', 13);
  await send('Для подтверждения надо написать @mira да', 14);
  assert.equal(jobs.length, 0);
  assert.equal(bus.published.length, 0);
  await send('@mira да', 15);
  assert.equal(jobs.length, 1);
});

test('addressed examples stay conversational even with a matching project label', async () => {
  const { send, rows, jobs, bus } = setup();
  rows.push({
    phrase: 'проверь мр это просто пример',
    intent: 'review',
    confirmed: 1,
    rejected: 0,
  });
  await send('@mira обнови описание — это просто пример', 10);
  await send('@mira проверь мр это просто пример', 11);
  await send('@mira update the description is just an example', 12);
  assert.equal(jobs.length, 0);
  assert.equal(bus.published.length, 3);
  for (const command of bus.published) {
    assert.equal(command.kind, 'reply');
    assert.equal(command.payload.routing, undefined);
  }
});

test('a worker guess cannot authorize conditional or compound writes', async () => {
  const { send, decide, jobs, notes, bus, rows } = setup();
  await send('@mira обнови описание если сборка пройдет', 10);
  await decide('describe');
  assert.match((await notes()).at(-1)?.body ?? '', /clarify/);
  assert.deepEqual(
    bus.published.map((command) => command.kind),
    ['reply'],
  );
  const phrase = 'проверь мр и обнови описание';
  rows.push({ phrase, intent: 'review', confirmed: 1, rejected: 0 });
  await send(`@mira ${phrase}`, 11);
  await decide('review');
  assert.equal(jobs.length, 0);
  assert.match((await notes()).at(-1)?.body ?? '', /ask.review confirm/);
  await send('@mira да', 12);
  assert.equal(jobs.length, 1);
  await send('@mira проверь мр, обнови описание', 13);
  await decide('describe');
  assert.match((await notes()).at(-1)?.body ?? '', /ask.describe confirm/);
  assert.equal(
    bus.published.some((command) => command.kind === 'describe'),
    false,
  );
  assert.equal(rows.length, 1);
});

test('requests for examples and polite short requests still skip classification', async () => {
  const { send, bus, chat } = setup();
  const sources: string[] = [];
  chat.onIntentRoute = (source) => sources.push(source);
  await send('@mira show me an example', 10);
  await send('@mira проверь фикс, пожалуйста!', 11);
  await send('@mira check once more', 12);
  assert.deepEqual(sources, ['dictionary', 'dictionary', 'dictionary']);
  assert.equal(bus.published.length, 2);
});
