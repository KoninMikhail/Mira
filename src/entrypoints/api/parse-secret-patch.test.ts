/** Unit tests for admin secret patch parsing. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseSecretPatch } from './parse-secret-patch.ts';

void test('parseSecretPatch accepts one GITLAB_TOKEN string and trims it', () => {
  const parsed = parseSecretPatch({ GITLAB_TOKEN: '  abc  ' });
  assert.equal(parsed.ok, true);

  if (parsed.ok)
    assert.deepEqual(parsed.patch, { GITLAB_TOKEN: 'abc' });
});

void test('parseSecretPatch rejects a GITLAB_TOKEN array', () => {
  const parsed = parseSecretPatch({ GITLAB_TOKEN: [' key_a ', 'key_b'] });
  assert.equal(parsed.ok, false);

  if (!parsed.ok)
    assert.match(parsed.error, /GITLAB_TOKEN must be a non-empty string/);
});

void test('parseSecretPatch rejects unknown or empty keys', () => {
  assert.equal(parseSecretPatch({ DATABASE_URL: 'x' }).ok, false);
  assert.equal(parseSecretPatch({ GITLAB_TOKEN: '   ' }).ok, false);
  assert.equal(parseSecretPatch({}).ok, false);
  const unknown = parseSecretPatch({ LLM_API_KEY: 'x' });
  assert.equal(unknown.ok, false);
  if (!unknown.ok)
    assert.equal(unknown.error, 'unknown key: LLM_API_KEY');
});
