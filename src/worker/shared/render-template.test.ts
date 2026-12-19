/** Template substitution. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { renderTemplate } from './render-template.ts';

void test('renderTemplate substitutes known keys and blanks unknown ones', () => {
  const rendered = renderTemplate('a {{x}} b {{ y.z }} c {{missing}}', { x: '1', 'y.z': '2' });
  assert.equal(rendered, 'a 1 b 2 c ');
});
