import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_COMMAND_BYTES } from './constants.ts';
import { ContractError, type ContractErrorCode } from './contract-error.ts';
import { decodeCommand } from './decode-command.ts';
import { encodeCommand } from './encode-command.ts';
import { sampleDescribeCommand, sampleReplyCommand, sampleReviewCommand } from './fixtures.ts';

function expectContractError(fn: () => unknown, code: ContractErrorCode, path: string): void {
  assert.throws(
    fn,
    (error: unknown) =>
      error instanceof ContractError && error.code === code && error.path === path,
  );
}

function mutate(base: object, apply: (draft: any) => void): Buffer {
  const draft = structuredClone(base);
  apply(draft);
  return Buffer.from(JSON.stringify(draft));
}

test('review command round-trips', () => {
  const command = sampleReviewCommand();
  assert.deepEqual(decodeCommand(encodeCommand(command)), command);
});

test('describe command round-trips', () => {
  const command = sampleDescribeCommand();
  assert.deepEqual(decodeCommand(encodeCommand(command)), command);
});

test('reply command round-trips', () => {
  const command = sampleReplyCommand();
  assert.deepEqual(decodeCommand(encodeCommand(command)), command);
});

test('decodeCommand accepts a string', () => {
  const command = sampleReviewCommand();
  assert.deepEqual(decodeCommand(JSON.stringify(command)), command);
});

test('decodeCommand drops unknown keys', () => {
  const command = sampleReviewCommand();
  const bytes = mutate(command, (draft) => {
    draft.extra = 1;
    draft.target.extra = 1;
  });
  assert.deepEqual(decodeCommand(bytes), command);
});

test('decodeCommand drops policy.profile and policy.contextBudget', () => {
  const command = sampleReviewCommand();
  const decoded = decodeCommand(
    mutate(command, (draft) => {
      draft.policy.profile = 'node';
      draft.policy.contextBudget = { maxChunkTokens: 10, estimate: 'bytes' };
    }),
  );
  assert.deepEqual(Object.keys(decoded.policy).sort(), [
    'ignoredGlobs',
    'locale',
    'maxFindings',
    'strictness',
  ]);
  assert.deepEqual(decoded, command);
});

test('decodeCommand omits an absent ci payload', () => {
  const decoded = decodeCommand(
    mutate(sampleReviewCommand(), (draft) => {
      delete draft.payload.ci;
    }),
  );
  assert.equal(decoded.kind, 'review');
  if (decoded.kind !== 'review')
    assert.fail('expected a review command');
  assert.equal('ci' in decoded.payload, false);
});

test('decodeCommand omits an absent discussionId', () => {
  const decoded = decodeCommand(
    mutate(sampleReplyCommand(), (draft) => {
      delete draft.payload.discussionId;
    }),
  );
  assert.equal(decoded.kind, 'reply');
  if (decoded.kind !== 'reply')
    assert.fail('expected a reply command');
  assert.equal('discussionId' in decoded.payload, false);
});

const commandRejections: ReadonlyArray<{
  name: string;
  code: ContractErrorCode;
  path: string;
  bytes: () => Buffer | string;
}> = [
  {
    name: 'an oversized buffer',
    code: 'too-large',
    path: '',
    bytes: () => Buffer.alloc(MAX_COMMAND_BYTES + 1, 0x20),
  },
  { name: 'invalid JSON', code: 'malformed', path: '', bytes: () => '{not json' },
  { name: 'a JSON array', code: 'malformed', path: '', bytes: () => '[]' },
  { name: 'JSON null', code: 'malformed', path: '', bytes: () => 'null' },
  {
    name: 'a missing schemaVersion',
    code: 'unversioned',
    path: 'schemaVersion',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        delete draft.schemaVersion;
      }),
  },
  {
    name: 'schemaVersion 1',
    code: 'unsupported-version',
    path: 'schemaVersion',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.schemaVersion = 1;
      }),
  },
  {
    name: 'a string schemaVersion',
    code: 'unsupported-version',
    path: 'schemaVersion',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.schemaVersion = '1';
      }),
  },
  {
    name: 'an unknown kind',
    code: 'unknown-kind',
    path: 'kind',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.kind = 'deploy';
      }),
  },
  {
    name: 'an empty commandId',
    code: 'malformed',
    path: 'commandId',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.commandId = '';
      }),
  },
  {
    name: 'a commandId longer than 200 characters',
    code: 'malformed',
    path: 'commandId',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.commandId = 'x'.repeat(201);
      }),
  },
  {
    name: 'attempt 0',
    code: 'malformed',
    path: 'attempt',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.attempt = 0;
      }),
  },
  {
    name: 'a fractional attempt',
    code: 'malformed',
    path: 'attempt',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.attempt = 1.5;
      }),
  },
  {
    name: 'a non-ISO issuedAt',
    code: 'malformed',
    path: 'issuedAt',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.issuedAt = 'yesterday';
      }),
  },
  {
    name: 'a deadline that is not later than issuedAt',
    code: 'malformed',
    path: 'deadlineAt',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.deadlineAt = draft.issuedAt;
      }),
  },
  {
    name: 'a route that does not match the pattern',
    code: 'malformed',
    path: 'route',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.route = 'Default';
      }),
  },
  {
    name: 'an empty model',
    code: 'malformed',
    path: 'model',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.model = '';
      }),
  },
  {
    name: 'mrIid 0',
    code: 'malformed',
    path: 'target.mrIid',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.target.mrIid = 0;
      }),
  },
  {
    name: 'a credentialled clone URL',
    code: 'malformed',
    path: 'repo.httpUrl',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.repo.httpUrl = 'https://oauth2:secret@gitlab.example.com/g/a.git';
      }),
  },
  {
    name: 'an scp clone URL',
    code: 'malformed',
    path: 'repo.httpUrl',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.repo.httpUrl = 'git@gitlab.example.com:g/a.git';
      }),
  },
  {
    name: 'a diff head that differs from the target',
    code: 'malformed',
    path: 'repo.diffRefs.headSha',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.repo.diffRefs.headSha = 'd'.repeat(40);
      }),
  },
  {
    name: 'a non-boolean changed-file flag',
    code: 'malformed',
    path: 'mr.changedFiles[0].isBinary',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.mr.changedFiles[0].isBinary = 'no';
      }),
  },
  {
    name: 'an unknown strictness',
    code: 'malformed',
    path: 'policy.strictness',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.policy.strictness = 'harsh';
      }),
  },
  {
    name: 'maxFindings 0',
    code: 'malformed',
    path: 'policy.maxFindings',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.policy.maxFindings = 0;
      }),
  },
  {
    name: 'an unknown trigger',
    code: 'malformed',
    path: 'payload.trigger',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.payload.trigger = 'cron';
      }),
  },
  {
    name: 'an unknown mode',
    code: 'malformed',
    path: 'payload.mode',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.payload.mode = 'deep';
      }),
  },
  {
    name: 'an unknown CI status',
    code: 'malformed',
    path: 'payload.ci.status',
    bytes: () =>
      mutate(sampleReviewCommand(), (draft) => {
        draft.payload.ci.status = 'yellow';
      }),
  },
  {
    name: 'an unknown thread role',
    code: 'malformed',
    path: 'payload.thread[0].role',
    bytes: () =>
      mutate(sampleDescribeCommand(), (draft) => {
        draft.payload.thread[0] = { role: 'bot', body: 'x' };
      }),
  },
  {
    name: 'an unknown reply channel',
    code: 'malformed',
    path: 'payload.channel',
    bytes: () =>
      mutate(sampleReplyCommand(), (draft) => {
        draft.payload.channel = 'dm';
      }),
  },
  {
    name: 'a missing reply question',
    code: 'malformed',
    path: 'payload.question',
    bytes: () =>
      mutate(sampleReplyCommand(), (draft) => {
        delete draft.payload.question;
      }),
  },
];

for (const row of commandRejections)
  test(`decodeCommand rejects ${row.name}`, () => {
    expectContractError(() => decodeCommand(row.bytes()), row.code, row.path);
  });
