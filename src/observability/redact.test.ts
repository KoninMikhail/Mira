import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLogger } from './logger.ts';
import { redact } from './redact.ts';

const REAL_TOKEN = 'glpat-abcdefghijklmnopqrstuvwxyz123456';

void test('redact and logger: mask diff, token fields, oauth2 URLs, and long secrets', () => {
  const diffBody = 'line one\nline two\nline three';
  const oauthUrl = `https://oauth2:${REAL_TOKEN}@gitlab.example.com/group/app.git`;
  const redacted = redact({
    diff: diffBody,
    prompt: 'secret prompt body',
    token: REAL_TOKEN,
    apiKey: REAL_TOKEN,
    authorization: `Bearer ${REAL_TOKEN}`,
    nested: { git_token: REAL_TOKEN },
    message: oauthUrl,
    bareSecret: REAL_TOKEN,
  }) as Record<string, unknown>;

  assert.equal(redacted['diff'], `<diff ${Buffer.byteLength(diffBody, 'utf8')} bytes>`);
  assert.equal(
    redacted['prompt'],
    `<prompt ${Buffer.byteLength('secret prompt body', 'utf8')} bytes>`,
  );
  assert.equal(redacted['token'], '***');
  assert.equal(redacted['apiKey'], '***');
  assert.equal(redacted['authorization'], '***');
  assert.deepEqual(redacted['nested'], { git_token: '***' });
  assert.equal(redacted['message'], `https://oauth2:***@gitlab.example.com/group/app.git`);
  assert.equal(redacted['bareSecret'], '***');

  const lines: string[] = [];
  const logger = createLogger({ sink: (line) => lines.push(line) });

  logger.info('context.built', {
    diff: diffBody,
    token: REAL_TOKEN,
    repoUrl: oauthUrl,
  });

  const output = lines[0] ?? '';
  assert.ok(!output.includes(REAL_TOKEN));
  assert.ok(!output.includes(diffBody));
  const parsed = JSON.parse(output) as Record<string, unknown>;
  assert.equal(parsed['diff'], `<diff ${Buffer.byteLength(diffBody, 'utf8')} bytes>`);
  assert.equal(parsed['token'], '***');
  assert.equal(parsed['repoUrl'], `https://oauth2:***@gitlab.example.com/group/app.git`);
});
