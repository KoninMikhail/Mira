/** Note handler: commands stay local; chat and description rewrites dispatch. */
import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { sampleReviewCommand } from '../../contracts/worker/fixtures.ts';
import { findingMarker, REPLY_MARKER, STATUS_MARKER } from '../chatops/index.ts';
import type { AssistantDispatch } from '../dispatch/index.ts';
import type { ReviewJob } from '../domain/index.ts';
import type { StoredReview } from '../operator/index.ts';
import { defaultProjectPolicy } from '../policy/index.ts';
import {
  FakeIgnoreStore,
  FakeTranslator,
  FakeVcsWriter,
  InMemoryCommandLedger,
} from '../ports/fakes/index.ts';
import type { MrDiscussion } from '../ports/index.ts';
import type { HandleMrNoteDeps, IncomingMrNote } from './handle-note.ts';
import { DESCRIPTION_UPDATED_REPLY, handleMrNote } from './handle-note.ts';
import { DESCRIPTION_UPDATED_REPLY as exportedReply } from './index.ts';
import { threadMessages } from './thread-messages.ts';

const NOW = new Date('2026-06-21T12:00:00.000Z');

function translator(): FakeTranslator {
  return new FakeTranslator()
    .setText('ru', 'chatops', 'modelFallback', 'модельке')
    .setText('ru', 'chatops', 'errorFooter', 'Тегни снова.')
    .setText('ru', 'chatops', 'discussionUnavailable', 'Could not load the discussion.')
    .setText('ru', 'chatops', 'help', 'Команды Mira: review, ignore.')
    .setText('ru', 'chatops', 'status.idle', 'Сейчас ничего не запущено.')
    .setText('ru', 'chatops', 'status.running', 'В работе: {{count}}.')
    .setText('ru', 'chatops', 'status.noReview', 'Ревью ещё не записано.')
    .setText(
      'ru',
      'chatops',
      'status.lastReview',
      'Последнее ревью: {{createdAt}}, коммит {{headSha}}, вердикт {{verdict}}.',
    )
    .setList('ru', 'chatops', 'queued.reply', ['Зову {{model}}.'])
    .setList('ru', 'chatops', 'queued.review', ['Ревью через {{model}}.'])
    .setList('ru', 'chatops', 'queued.rewrite', ['Описание через {{model}}.'])
    .setList('ru', 'chatops', 'ignore', ['Спрятала замечание.'])
    .setList('ru', 'chatops', 'unignore', ['Вернула замечание.'])
    .setList('ru', 'chatops', 'alreadyRunning', ['Уже крутится.'])
    .setList('ru', 'chatops', 'error.generic', ['Сломалось.'])
    .setList('ru', 'chatops', 'unknown', ['Такой команды я не знаю.'])
    .setText('ru', 'chatops', 'unknownHint', 'Список команд: `@mira help`.');
}

function seedFindingThread(writer: FakeVcsWriter): void {
  writer.seedDiscussion('group/app', 7, {
    id: 'd1',
    resolved: false,
    individualNote: false,
    notes: [
      {
        id: 1,
        body: `${findingMarker('ab'.repeat(32))}\nNull deref`,
        author: 'mira',
        system: false,
      },
    ],
  });
}

const storedReview: StoredReview = {
  projectId: 'group/app',
  mrIid: 7,
  headSha: 'f00dfacecafe1234',
  promptVersion: 'review.v5',
  partitionVersion: 'single.v1',
  verdict: 'risks',
  summary: 'two issues',
  createdAt: '2026-06-21T11:00:00.000Z',
};

function baseNote(overrides: Partial<IncomingMrNote> = {}): IncomingMrNote {
  const note: IncomingMrNote = {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'abc1234',
    body: 'это точно баг?',
    action: 'create',
    system: false,
    author: 'dev',
  };
  return { ...note, ...overrides };
}

function makeDeps(
  overrides: {
    writer?: FakeVcsWriter;
    dispatch?: AssistantDispatch;
    reviews?: StoredReview[];
    reviewsError?: boolean;
    ledger?: InMemoryCommandLedger;
  } = {},
): HandleMrNoteDeps & {
  writer: FakeVcsWriter;
  jobs: ReviewJob[];
  calls: Array<Parameters<AssistantDispatch>[0]>;
  logs: Array<{ level: string; message: string; fields: Record<string, unknown> }>;
} {
  const writer = overrides.writer ?? new FakeVcsWriter();
  const jobs: ReviewJob[] = [];
  const calls: Array<Parameters<AssistantDispatch>[0]> = [];
  const logs: Array<{ level: string; message: string; fields: Record<string, unknown> }> = [];
  const record =
    (level: string) =>
    (message: string, fields?: Record<string, unknown>): void => {
      logs.push({ level, message, fields: fields ?? {} });
    };
  const deps: HandleMrNoteDeps = {
    enqueueReview: async (job: ReviewJob) => {
      jobs.push(job);
      return true;
    },
    ignoreStore: new FakeIgnoreStore(),
    reviewStatus: {
      listReviews: () =>
        overrides.reviewsError
          ? Promise.reject(new Error('db down'))
          : Promise.resolve(overrides.reviews ?? []),
    },
    commandLedger: overrides.ledger ?? new InMemoryCommandLedger(),
    writer,
    resolvePolicy: () => defaultProjectPolicy,
    resolveModel: () => 'claude-sonnet-4-5',
    translator: translator(),
    publishReplies: true,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    now: () => NOW,
    botUsername: 'mira',
    assistantDispatch:
      overrides.dispatch
      ?? ((input) => {
        calls.push(input);
        return Promise.resolve('dispatched');
      }),
  };
  return Object.assign(deps, { writer, jobs, calls, logs });
}

describe('handleMrNote', () => {
  it('enqueues @mira review and ignores fingerprints without chatting', async () => {
    const deps = makeDeps();
    await handleMrNote(baseNote({ body: '@mira review' }), deps);
    assert.equal(deps.jobs.length, 1);
    assert.equal(deps.jobs[0]?.trigger, 'chatops');
    assert.equal(deps.jobs[0]?.ackNoteId, 1);
    assert.equal(deps.calls.length, 0);
    const notes = await deps.writer.listNotes('group/app', 7);
    assert.equal(notes[0]?.body.includes(STATUS_MARKER), true);
    assert.match(notes[0]?.body ?? '', /Claude/);

    const ignoreDeps = makeDeps();
    await handleMrNote(baseNote({ body: '@mira ignore deadbeef' }), ignoreDeps);
    const muted = await ignoreDeps.ignoreStore.ignored('group/app', 7);
    assert.equal(muted.has('deadbeef'), true);
    assert.equal(ignoreDeps.calls.length, 0);
    const ignoreNotes = await ignoreDeps.writer.listNotes('group/app', 7);
    assert.match(ignoreNotes[0]?.body ?? '', /Спрятала замечание/);
  });

  it('answers help and a bare mention with the command list, without the model', async () => {
    for (const body of ['@mira help', '@mira', 'hi @mira']) {
      const deps = makeDeps();
      await handleMrNote(baseNote({ body }), deps);
      assert.equal(deps.jobs.length, 0, body);
      assert.equal(deps.calls.length, 0, body);
      const notes = await deps.writer.listNotes('group/app', 7);
      assert.equal(notes.length, 1, body);
      assert.equal(notes[0]?.body, `${REPLY_MARKER}\n\nКоманды Mira: review, ignore.`);
    }
  });

  it('keeps a local joke and help hint for malformed commands and playful requests', async () => {
    for (const body of [
      '@mira ignore',
      '@mira ignore `deadbeef`',
      '@mira /foobar',
      '@mira танцуй',
    ]) {
      const deps = makeDeps();
      await handleMrNote(baseNote({ body }), deps);
      assert.equal(deps.jobs.length, 0, body);
      assert.equal(deps.calls.length, 0, body);
      assert.equal((await deps.ignoreStore.ignored('group/app', 7)).size, 0);
      const notes = await deps.writer.listNotes('group/app', 7);
      assert.equal(notes.length, 1, body);
      assert.equal(
        notes[0]?.body,
        `${REPLY_MARKER}\n\nТакой команды я не знаю.\n\nСписок команд: \`@mira help\`.`,
        body,
      );
    }
  });

  it('answers free-form root questions without enqueuing a review', async () => {
    for (const body of ['@mira help me understand this retry loop', '@mira why?']) {
      const deps = makeDeps();
      await handleMrNote(baseNote({ body }), deps);
      assert.equal(deps.calls.length, 1);
      assert.equal(deps.calls[0]?.channel, 'root');
      assert.equal(deps.calls[0]?.note.body, body);
      assert.equal(deps.jobs.length, 0);
    }
  });

  it('ignores a human exchange in a Mira thread without even fetching it', async () => {
    const deps = makeDeps();
    seedFindingThread(deps.writer);
    let reads = 0;
    const read = deps.writer.getDiscussion.bind(deps.writer);
    deps.writer.getDiscussion = (...args) => {
      reads += 1;
      return read(...args);
    };
    for (const [author, body] of [
      ['alice', '@bob а тут есть проверка?'],
      ['bob', 'Да, в middleware.'],
      ['alice', '> @mira review\nСпасибо!'],
      ['bob', 'Исправил, можно закрыть'],
    ] as const)
      await handleMrNote(baseNote({ author, body, discussionId: 'd1' }), deps);
    assert.equal(reads, 0);
    assert.deepEqual(deps.calls, []);
    assert.deepEqual(deps.jobs, []);
    assert.deepEqual(await deps.writer.listNotes('group/app', 7), []);
  });

  it('recovers the original switch finding after a transient discussion read failure', async () => {
    const deps = makeDeps();
    const body = '@mira предложи своё исправление';
    const finding = `${findingMarker('ab'.repeat(32))}\n.switch-inline span affects .el-switch__core`;
    deps.writer.seedDiscussion('group/app', 7, {
      id: 'd1',
      resolved: false,
      individualNote: false,
      notes: [
        {
          id: 5896,
          author: 'mira',
          body: finding,
          system: false,
          position: { path: 'resources/css/app.scss', line: 2616 },
        },
        { id: 5905, author: 'dev', body, system: false },
      ],
    });
    const read = deps.writer.getDiscussion.bind(deps.writer);
    deps.writer.getDiscussion = async () => {
      deps.writer.getDiscussion = read;
      throw new Error('temporarily unavailable');
    };

    await handleMrNote(baseNote({ body, discussionId: 'd1', noteId: 5905 }), deps);

    assert.equal(deps.calls.length, 1);
    const call = deps.calls[0];
    assert.equal(call?.channel, 'thread');
    assert.deepEqual(call.thread, [{ role: 'mira', author: 'mira', body: finding }]);
    assert.equal(
      call.note.body,
      `${body}\n\nOriginal discussion location: resources/css/app.scss:2616`,
    );
    assert.equal((await read('group/app', 7, 'd1')).notes.length, 3);
  });

  it('answers in place without a root chat or review after two failed reads', async () => {
    const deps = makeDeps();
    seedFindingThread(deps.writer);
    let reads = 0;
    deps.writer.getDiscussion = async () => {
      reads += 1;
      throw new Error('unavailable');
    };
    await handleMrNote(
      baseNote({ body: '@mira предложи своё исправление', discussionId: 'd1', noteId: 5905 }),
      deps,
    );

    assert.equal(reads, 2);
    assert.deepEqual(deps.calls, []);
    assert.deepEqual(deps.jobs, []);
    const [discussion] = await deps.writer.listDiscussions('group/app', 7);
    assert.equal(discussion?.notes.length, 2);
    assert.equal(discussion.notes[1]?.body, `${REPLY_MARKER}\n\nCould not load the discussion.`);
  });

  it('checks one fix in a human thread with its anchor and only the preceding conversation', async () => {
    const deps = makeDeps();
    const body = '@mira проверь моё исправление\n```ts\nif (!user) return;\n```';
    deps.writer.seedDiscussion('group/app', 7, {
      id: 'd1',
      resolved: false,
      individualNote: false,
      notes: [
        {
          id: 1,
          body: 'Can user be null?',
          author: 'alice',
          system: false,
          position: { path: 'src/a.ts', line: 42 },
        },
        { id: 2, body: 'Added a guard.', author: 'bob', system: false },
        { id: 3, body: STATUS_MARKER, author: 'mira', system: false },
        { id: 4, body, author: 'bob', system: false },
        { id: 5, body: 'Later comment', author: 'alice', system: false },
      ],
    });
    await handleMrNote(baseNote({ body, discussionId: 'd1', noteId: 4, author: 'bob' }), deps);
    assert.equal(deps.calls.length, 1);
    const call = deps.calls[0];
    assert.equal(call?.channel, 'thread');
    assert.equal(call.discussionId, 'd1');
    assert.deepEqual(
      call.thread.map((turn) => turn.body),
      ['Can user be null?', 'Added a guard.'],
    );
    assert.ok(call.note.body.includes(body));
    assert.ok(call.note.body.includes('src/a.ts:42'));
    assert.deepEqual(deps.jobs, []);
    assert.deepEqual(deps.writer.approvals, []);
    assert.equal((await deps.writer.getDiscussion('group/app', 7, 'd1')).resolved, false);
  });

  it('unignores a fingerprint through the ignore store', async () => {
    const deps = makeDeps();
    await deps.ignoreStore.ignore('group/app', 7, 'deadbeef');
    await handleMrNote(baseNote({ body: '@mira unignore deadbeef' }), deps);
    assert.equal((await deps.ignoreStore.ignored('group/app', 7)).has('deadbeef'), false);
    assert.equal(deps.calls.length, 0);
    const notes = await deps.writer.listNotes('group/app', 7);
    assert.match(notes[0]?.body ?? '', /Вернула замечание/);
  });

  it('answers status from the store: running commands and the last review', async () => {
    const ledger = new InMemoryCommandLedger();
    const command = sampleReviewCommand();
    await ledger.insert({ ...command, target: { ...command.target, mrIid: 7 } }, {}, NOW);
    const deps = makeDeps({ ledger, reviews: [storedReview] });
    await handleMrNote(baseNote({ body: '@mira status' }), deps);
    assert.equal(deps.calls.length, 0);
    const notes = await deps.writer.listNotes('group/app', 7);
    assert.equal(
      notes[0]?.body,
      [
        REPLY_MARKER,
        '',
        'В работе: 1.',
        'Последнее ревью: 2026-06-21T11:00:00.000Z, коммит f00dface, вердикт risks.',
      ].join('\n'),
    );
  });

  it('answers status with idle and no-review lines when the store is empty', async () => {
    const deps = makeDeps();
    await handleMrNote(baseNote({ body: '@mira status' }), deps);
    const notes = await deps.writer.listNotes('group/app', 7);
    assert.equal(
      notes[0]?.body,
      `${REPLY_MARKER}\n\nСейчас ничего не запущено.\nРевью ещё не записано.`,
    );
  });

  it('answers status with a generic error and logs when the store read fails', async () => {
    const deps = makeDeps({ reviewsError: true });
    await handleMrNote(baseNote({ body: '@mira status' }), deps);
    assert.equal(deps.calls.length, 0);
    assert.equal(
      deps.logs.some((entry) => entry.message === 'chatops.status.failed'),
      true,
    );
    const notes = await deps.writer.listNotes('group/app', 7);
    assert.match(notes[0]?.body ?? '', /Сломалось\./);
  });

  it('enqueues a Russian review alias without chatting', async () => {
    const deps = makeDeps();
    await handleMrNote(baseNote({ body: '@mira давай новое ревью' }), deps);
    assert.equal(deps.jobs.length, 1);
    assert.equal(deps.jobs[0]?.trigger, 'chatops');
    assert.equal(deps.calls.length, 0);
  });

  it('posts a status note then dispatch a reply in a Mira finding thread', async () => {
    const writer = new FakeVcsWriter();
    const fp = 'ab'.repeat(32);
    const discussion: MrDiscussion = {
      id: 'd1',
      resolved: false,
      individualNote: false,
      notes: [
        {
          id: 1,
          body: `${findingMarker(fp)}\nNull deref`,
          author: 'mira',
          system: false,
        },
      ],
    };
    writer.seedDiscussion('group/app', 7, discussion);
    const deps = makeDeps({ writer });
    const thread = threadMessages(discussion, 'mira');
    await handleMrNote(baseNote({ body: '@mira это точно баг?', discussionId: 'd1' }), deps);

    assert.equal(deps.calls.length, 1);
    assert.equal(deps.calls[0]?.channel, 'thread');
    assert.deepEqual(deps.calls[0]?.thread, thread);
    assert.equal(deps.calls[0]?.discussionId, 'd1');
    assert.equal(deps.calls[0]?.ackNoteId, 2);
    assert.equal(deps.calls[0]?.policy, defaultProjectPolicy);
    const stored = await writer.getDiscussion('group/app', 7, 'd1');
    assert.equal(stored.notes.length, 2);
    assert.equal(stored.notes[1]?.body.includes(STATUS_MARKER), true);
  });

  it('posts a status for a root question in the same discussion', async () => {
    const writer = new FakeVcsWriter();
    writer.seedDiscussion('group/app', 7, {
      id: 'root-1',
      resolved: false,
      individualNote: true,
      notes: [],
    });
    const deps = makeDeps({ writer });
    await handleMrNote(
      baseNote({ body: '@mira зачем этот helper?', discussionId: 'root-1' }),
      deps,
    );

    assert.equal(deps.calls.length, 1);
    assert.equal(deps.calls[0]?.channel, 'root');
    assert.equal(deps.calls[0]?.discussionId, 'root-1');
    assert.equal(deps.jobs.length, 0);
    const stored = await writer.getDiscussion('group/app', 7, 'root-1');
    assert.equal(stored.notes.length, 1);
    assert.equal(stored.notes[0]?.body.startsWith(STATUS_MARKER), true);
  });

  it('dispatches a rewrite without patching the description', async () => {
    const writer = new FakeVcsWriter();
    writer.seedDiscussion('group/app', 7, {
      id: 'root-1',
      resolved: false,
      individualNote: true,
      notes: [
        {
          id: 50,
          body: '@mira улучши мой mr сообщение',
          author: 'dev',
          system: false,
        },
      ],
    });
    const deps = makeDeps({ writer });
    await handleMrNote(
      baseNote({ body: '@mira улучши мой mr сообщение', discussionId: 'root-1' }),
      deps,
    );

    assert.equal(deps.calls.length, 1);
    assert.equal(deps.calls[0]?.channel, 'rewrite-description');
    assert.deepEqual(writer.mrDescriptions, []);
    const discussion = await writer.getDiscussion('group/app', 7, 'root-1');
    assert.equal(discussion.notes.length, 2);
  });

  it('skips the bot note', async () => {
    const writer = new FakeVcsWriter();
    writer.seedDiscussion('group/app', 7, {
      id: 'd1',
      resolved: false,
      individualNote: false,
      notes: [
        {
          id: 1,
          body: `${findingMarker('aa'.repeat(32))}\nfinding`,
          author: 'mira',
          system: false,
        },
      ],
    });
    const deps = makeDeps({ writer });
    await handleMrNote(baseNote({ body: '@mira why?', author: 'mira', discussionId: 'd1' }), deps);
    assert.equal(deps.calls.length, 0);
  });

  it('does not dispatch a thread reply with an empty head', async () => {
    const writer = new FakeVcsWriter();
    seedFindingThread(writer);
    const deps = makeDeps({ writer });
    await handleMrNote(baseNote({ body: '@mira почему?', discussionId: 'd1', headSha: '' }), deps);
    assert.equal(deps.calls.length, 0);
  });

  it('logs a dispatcher failure and still resolves', async () => {
    const writer = new FakeVcsWriter();
    seedFindingThread(writer);
    const deps = makeDeps({
      writer,
      dispatch: () => Promise.reject(new Error('boom')),
    });
    await handleMrNote(baseNote({ body: '@mira почему?', discussionId: 'd1' }), deps);
    const failed = deps.logs.filter(
      (entry) => entry.level === 'error' && entry.message === 'assistant.failed',
    );
    assert.equal(failed.length, 1);
    assert.equal(failed[0]?.fields['error'], 'boom');
    assert.equal(failed[0]?.fields['channel'], 'thread');
    const stored = await writer.getDiscussion('group/app', 7, 'd1');
    assert.match(stored.notes.at(-1)?.body ?? '', /Сломалось/);
  });

  it('exports the description-updated reply', () => {
    assert.equal(exportedReply, DESCRIPTION_UPDATED_REPLY);
    assert.equal(
      exportedReply,
      'Переписала описание MR. Открой шапку запроса — если надо иначе, скажи.',
    );
  });
});
