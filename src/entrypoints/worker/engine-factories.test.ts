/** Engine factory map covers every configured engine. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { ENGINE_FACTORIES } from './engine-factories.ts';

test('ENGINE_FACTORIES lists every engine', () => {
  assert.deepEqual(Object.keys(ENGINE_FACTORIES).sort(), [
    'anthropic',
    'cli',
    'cursor',
    'openai',
    'opencode',
  ]);
});
