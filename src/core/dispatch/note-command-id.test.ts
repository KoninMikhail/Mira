import assert from 'node:assert/strict';
import { test } from 'node:test';

import { noteCommandId } from './note-command-id.ts';

const now = new Date('2026-01-01T00:00:00.000Z');

void test('noteCommandId uses the note id or the issue time', () => {
  assert.equal(noteCommandId('reply', 'group/app', 42, 8, now), 'reply:group/app:42:note:8');
  assert.equal(
    noteCommandId('reply', 'group/app', 42, undefined, now),
    'reply:group/app:42:at:2026-01-01T00:00:00.000Z',
  );
});
