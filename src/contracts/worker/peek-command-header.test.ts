import assert from 'node:assert/strict';
import { test } from 'node:test';

import { encodeCommand } from './encode-command.ts';
import { sampleReviewCommand } from './fixtures.ts';
import { peekCommandHeader } from './peek-command-header.ts';

function mutate(base: object, apply: (draft: any) => void): Buffer {
  const draft = structuredClone(base);
  apply(draft);
  return Buffer.from(JSON.stringify(draft));
}

const REVIEW_HEADER = {
  commandId: 'review:group/app:42:aaaa',
  kind: 'review' as const,
  attempt: 1,
  route: 'default',
  model: 'gpt-test',
  headSha: 'a'.repeat(40),
};

test('peekCommandHeader reads a valid review command', () => {
  assert.deepEqual(peekCommandHeader(encodeCommand(sampleReviewCommand())), REVIEW_HEADER);
});

test('peekCommandHeader does not validate the body', () => {
  const bytes = mutate(sampleReviewCommand(), (draft) => {
    draft.policy.strictness = 'harsh';
  });
  assert.deepEqual(peekCommandHeader(bytes), REVIEW_HEADER);
});

test('peekCommandHeader fills missing route and headSha', () => {
  const bytes = mutate(sampleReviewCommand(), (draft) => {
    delete draft.route;
    delete draft.target;
  });
  assert.deepEqual(peekCommandHeader(bytes), { ...REVIEW_HEADER, route: '', headSha: '' });
});

test('peekCommandHeader returns undefined when the header is unusable', () => {
  assert.equal(peekCommandHeader('{not json'), undefined);
  assert.equal(
    peekCommandHeader(
      mutate(sampleReviewCommand(), (draft) => {
        draft.kind = 'deploy';
      }),
    ),
    undefined,
  );
  assert.equal(
    peekCommandHeader(
      mutate(sampleReviewCommand(), (draft) => {
        draft.commandId = '';
      }),
    ),
    undefined,
  );
  assert.equal(
    peekCommandHeader(
      mutate(sampleReviewCommand(), (draft) => {
        draft.attempt = 0;
      }),
    ),
    undefined,
  );
});
