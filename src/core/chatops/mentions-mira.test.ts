import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mentionsMira } from './mentions-mira.ts';

describe('parseChatOps', () => {
  it('detects a mention without a whitelist command', () => {
    assert.equal(mentionsMira('@mira перепиши описание'), true);
    assert.equal(mentionsMira('ping @mirage'), false);
  });
});
