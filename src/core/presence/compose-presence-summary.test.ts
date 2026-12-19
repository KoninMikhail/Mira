import assert from 'node:assert/strict';
import { test } from 'node:test';

import { FakeTranslator } from '../ports/fakes/index.ts';
import { composePresenceSummary } from './compose-presence-summary.ts';

function presenceTranslator(): FakeTranslator {
  return new FakeTranslator()
    .setList('ru', 'presence', 'wait', ['wait-0', 'wait-1'])
    .setText('ru', 'presence', 'waitFooter', 'wait-footer')
    .setList('ru', 'presence', 'green', ['green-0'])
    .setList('ru', 'presence', 'rereview', ['again-0'])
    .setList('en', 'presence', 'wait', ['Required tests go first'])
    .setText('en', 'presence', 'waitFooter', 'ping @mira review');
}

void test('composePresenceSummary: wait includes footer', () => {
  const translator = presenceTranslator();
  const wait = composePresenceSummary(translator, 'wait', () => 0);
  assert.equal(wait, 'wait-0\n\nwait-footer');

  const green = composePresenceSummary(translator, 'green', () => 0);
  assert.equal(green, 'green-0');
  assert.equal(green.includes('@mira review'), false);

  const again = composePresenceSummary(translator, 'rereview', () => 0);
  assert.equal(again, 'again-0');
});

void test('composePresenceSummary: english locale uses the english pool', () => {
  const wait = composePresenceSummary(presenceTranslator(), 'wait', () => 0, 'en');
  assert.match(wait, /Required tests go first/);
  assert.match(wait, /@mira review/);
  assert.equal(wait.includes('Такс'), false);
  assert.equal(wait.includes('wait-0'), false);
});
