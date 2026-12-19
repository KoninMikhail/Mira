/** Assistant thread text. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { formatThread } from './format-thread.ts';

void test('formatThread renders an empty conversation and named authors', () => {
  assert.equal(formatThread([]), '(empty — first message in this conversation)');
  assert.equal(
    formatThread([
      { role: 'mira', body: 'x' },
      { role: 'user', author: 'bob', body: 'y' },
      { role: 'user', body: 'z' },
    ]),
    '- **mira**\nx\n\n- **user (@bob)**\ny\n\n- **user (@unknown)**\nz',
  );
});
