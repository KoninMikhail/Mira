/** Literal author context that must survive a description rewrite. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { preservesDescriptionContext } from './preserves-description-context.ts';

const items = [
  'Closes group/app#123',
  'See !42 and APP-123',
  '- [x] Verified in staging',
  '- [ ] Try an expired session',
  '![Screenshot](/uploads/abc/before.png)',
  '[Guide](docs/guide.md)',
  '[Design][mockup]',
  '[mockup]: https://example.org/ui',
  'Runbook: https://example.org/ops',
];

void test('allows rewriting prose, moving sections and filling in a blank MR', () => {
  const original = `Old text\r\n${items.join('\r\n')}`;
  const proposal = `## Why\nNew text\n${[...items].reverse().join('\n')}`;
  assert.ok(preservesDescriptionContext(original, proposal));
  assert.ok(preservesDescriptionContext('', proposal));
  assert.ok(preservesDescriptionContext(proposal, proposal));
});

void test('rejects dropped links, references, uploads and checklist state changes', () => {
  const original = items.join('\n');
  for (const item of items)
    assert.equal(preservesDescriptionContext(original, original.replace(item, '')), false, item);
  assert.equal(preservesDescriptionContext(original, original.replace('[ ]', '[x]')), false);
  assert.equal(preservesDescriptionContext(original, original.replace('Closes ', '')), false);
  assert.equal(preservesDescriptionContext(original, original.replace('!42', '!420')), false);
});
