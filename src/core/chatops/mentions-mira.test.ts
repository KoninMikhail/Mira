import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { mentionsMira } from './mentions-mira.ts';
import { parseChatOps } from './parse-chat-ops.ts';

describe('mentionsMira', () => {
  it('detects a mention without a whitelist command', () => {
    assert.equal(mentionsMira('@mira перепиши описание'), true);
    assert.equal(mentionsMira('ping @mirage'), false);
  });
  it('does not trigger chat or commands from quoted text, code, emails or longer handles', () => {
    for (const body of [
      '> @mira review\nI agree',
      '  >> @mira describe',
      '>>>\n@mira ignore deadbeef\n>>>',
      'Example: `@mira review`',
      '``literal ` @mira describe``',
      '```ts\n@mira review\n```',
      '~~~~\n```\n@mira status\n~~~~',
      '    @mira review',
      '<!-- @mira review -->',
      '<pre>\n@mira review\n</pre>',
      'I wrote «@mira review»',
      '\\@mira review',
      'alice@mira.io',
      'https://example.org/@mira',
      '@mira-team review',
      '@mira.bot review',
      '@mira_review_bot review',
    ]) {
      assert.equal(mentionsMira(body), false, body);
      assert.equal(parseChatOps(body), undefined, body);
    }
  });

  it('recognizes an actual command after a quoted example', () => {
    const body = '> @mira review\n```sh\n@mira describe\n```\n@MIRA status';
    assert.equal(mentionsMira(body), true);
    assert.deepEqual(parseChatOps(body), { kind: 'status' });
  });
});
