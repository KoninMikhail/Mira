import assert from 'node:assert/strict';
import { test } from 'node:test';

import { InMemoryCommandSource } from './in-memory-command-source.ts';

test('a delivery can settle only once', async () => {
  const source = new InMemoryCommandSource();
  source.push(Buffer.from('a'));
  const delivery = await source.take(new AbortController().signal);
  assert.ok(delivery);
  await delivery.ack();
  assert.throws(() => delivery.ack(), /delivery already settled/);
});
