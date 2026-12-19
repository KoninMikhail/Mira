/** Glob patterns copied for the cursor adapter: `**`, `*`, `?`, no braces. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { compileGlobPattern } from './compile-glob-pattern.ts';

test('**/*.ts matches a nested path, a bare file, and rejects js', () => {
  const pattern = compileGlobPattern('**/*.ts');
  assert.equal(pattern.test('src/a.ts'), true);
  assert.equal(pattern.test('a.ts'), true);
  assert.equal(pattern.test('a.js'), false);
});

test('*.ts matches only a file in the current segment', () => {
  const pattern = compileGlobPattern('*.ts');
  assert.equal(pattern.test('src/a.ts'), false);
  assert.equal(pattern.test('a.ts'), true);
});

test('src/nested/** matches a file under that directory', () => {
  assert.equal(compileGlobPattern('src/nested/**').test('src/nested/b.ts'), true);
});

test('? matches one non-slash character', () => {
  const pattern = compileGlobPattern('a?c');
  assert.equal(pattern.test('abc'), true);
  assert.equal(pattern.test('a/c'), false);
});

test('brace groups are not expanded', () => {
  assert.equal(compileGlobPattern('*.{ts,tsx}').test('a.ts'), false);
});
