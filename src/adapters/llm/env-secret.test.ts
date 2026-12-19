import assert from 'node:assert/strict';
import { test } from 'node:test';

import { envSecret } from './env-secret.ts';

test('envSecret returns the trimmed value and sees a later write', () => {
  const env: NodeJS.ProcessEnv = { K: '  one  ' };
  const source = envSecret('K', env);
  assert.equal(source.read(), 'one');
  env['K'] = 'new';
  assert.equal(source.read(), 'new');
});

test('envSecret rejects a missing value', () => {
  assert.throws(() => envSecret('K', {}).read(), { message: 'K is empty' });
});

test('envSecret rejects a blank value', () => {
  assert.throws(() => envSecret('K', { K: '  ' }).read(), { message: 'K is empty' });
});
