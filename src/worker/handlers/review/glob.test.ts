import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileGlobPattern, matchesAny } from './glob.ts';

void test('matchesAny: segment-aware globs', () => {
  assert.equal(matchesAny('package-lock.json', ['**/package-lock.json']), true);
  assert.equal(matchesAny('src/dist/out.js', ['**/dist/**']), true);
  assert.equal(matchesAny('src/app.ts', ['**/dist/**']), false);
  assert.equal(matchesAny('docs/readme.md', ['*.md']), false);
  assert.equal(matchesAny('readme.md', ['*.md']), true);
  assert.equal(matchesAny('docs/readme.md', ['**/*.md']), true);
  assert.equal(matchesAny('a/b/c.ts', ['a/?/c.ts']), true);
});

void test('compileGlobPattern: escapes regex metacharacters in literals', () => {
  const pattern = compileGlobPattern('src/app.test.ts');
  assert.match('src/app.test.ts', pattern);
  assert.doesNotMatch('srcXappXtestXts', pattern);
});
