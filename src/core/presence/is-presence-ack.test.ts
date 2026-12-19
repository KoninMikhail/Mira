import assert from 'node:assert/strict';
import { test } from 'node:test';

import { PRESENCE_ACK_NOTE } from './constants.ts';
import { isPresenceAck } from './is-presence-ack.ts';
import { presenceAckResult } from './presence-ack-result.ts';

void test('isPresenceAck: sentinel only', () => {
  assert.equal(isPresenceAck(presenceAckResult('hi', 'wait')), true);
  assert.equal(isPresenceAck({ verdict: 'ok', summary: 'hi', findings: [] }), false);
  assert.equal(PRESENCE_ACK_NOTE, 'presence-ack');
});
