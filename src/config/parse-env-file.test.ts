/** Unit tests for the `.env` parser. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { parseEnvFile } from './parse-env-file.ts';

void test('parseEnvFile skips comments and unquotes values', () => {
  const parsed = parseEnvFile(
    [
      '# heading',
      'LLM_API_KEY=plain',
      'GITLAB_TOKEN="quoted value"',
      "SAMPLE_TOKEN='single'",
      'export GITLAB_BASE_URL=https://gitlab.example.com',
      'EMPTY=',
      'WITH_COMMENT=foo # note',
      '',
    ].join('\n'),
  );

  assert.equal(parsed['LLM_API_KEY'], 'plain');
  assert.equal(parsed['GITLAB_TOKEN'], 'quoted value');
  assert.equal(parsed['SAMPLE_TOKEN'], 'single');
  assert.equal(parsed['GITLAB_BASE_URL'], 'https://gitlab.example.com');
  assert.equal(parsed['EMPTY'], '');
  assert.equal(parsed['WITH_COMMENT'], 'foo');
});
