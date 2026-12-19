import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeTranslator } from './fake-translator.ts';

void test('FakeTranslator: returns seeded copy and fills {{name}}', () => {
  const translator = new FakeTranslator()
    .setText('ru', 'unavailable', 'technical', 'Технически: {{detail}}')
    .setList('en', 'presence', 'wait', ['one', 'two']);

  assert.equal(
    translator.text('ru', 'unavailable', 'technical', { detail: 'boom' }),
    'Технически: boom',
  );
  assert.deepEqual(translator.list('en', 'presence', 'wait'), ['one', 'two']);
  assert.throws(() => translator.text('ru', 'presence', 'missing'), /missing text/);
});
