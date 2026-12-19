/** Optional auto-webhook env: off by default, strict when the flag is on. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { readAutoWebhookSettings } from './auto-webhook.ts';

const PUBLIC_URL = 'https://mira.example.com/';
const HOOK_URL = 'https://mira.example.com/webhook';
const PUBLIC_URL_ERROR =
  'MIRA_AUTO_WEBHOOK=true requires MIRA_PUBLIC_URL (absolute http or https URL)';

void test('readAutoWebhookSettings is off when the flag is unset', () => {
  assert.equal(readAutoWebhookSettings({}, 's'), undefined);
});

void test('readAutoWebhookSettings is off for false-like flags without a public URL', () => {
  for (const flag of ['', 'false', '0', 'off', ' OFF '])
    assert.equal(readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: flag }, 's'), undefined);
});

void test('readAutoWebhookSettings builds the hook URL and the default interval', () => {
  assert.deepEqual(
    readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: PUBLIC_URL }, 's'),
    { hookUrl: HOOK_URL, intervalMs: 300_000 },
  );
});

void test('readAutoWebhookSettings treats 1, on, and TRUE as on', () => {
  for (const flag of ['1', 'on', ' TRUE '])
    assert.deepEqual(
      readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: flag, MIRA_PUBLIC_URL: PUBLIC_URL }, 's'),
      { hookUrl: HOOK_URL, intervalMs: 300_000 },
    );
});

void test('readAutoWebhookSettings keeps a base path and drops trailing slashes', () => {
  const settings = readAutoWebhookSettings(
    { MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: 'https://example.com/mira//' },
    's',
  );
  assert.equal(settings?.hookUrl, 'https://example.com/mira/webhook');
});

void test('readAutoWebhookSettings reads a positive integer interval and ignores junk', () => {
  const on = { MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: 'https://mira.example.com' };
  assert.equal(
    readAutoWebhookSettings({ ...on, MIRA_HOOK_RECONCILE_MS: '60000' }, 's')?.intervalMs,
    60_000,
  );
  for (const raw of ['abc', '0', '-5', '1.5'])
    assert.equal(
      readAutoWebhookSettings({ ...on, MIRA_HOOK_RECONCILE_MS: raw }, 's')?.intervalMs,
      300_000,
    );
});

void test('readAutoWebhookSettings rejects an unknown flag', () => {
  assert.throws(() => readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: 'yes' }, 's'), {
    message: 'MIRA_AUTO_WEBHOOK must be true or false, got "yes"',
  });
});

void test('readAutoWebhookSettings requires an absolute http(s) public URL when on', () => {
  assert.throws(() => readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: 'true' }, 's'), {
    message: PUBLIC_URL_ERROR,
  });
  assert.throws(
    () =>
      readAutoWebhookSettings(
        { MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: 'mira.example.com' },
        's',
      ),
    { message: PUBLIC_URL_ERROR },
  );
  assert.throws(
    () => readAutoWebhookSettings({ MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: 'ftp://x' }, 's'),
    { message: PUBLIC_URL_ERROR },
  );
});

void test('readAutoWebhookSettings requires a webhook secret when on', () => {
  assert.throws(
    () =>
      readAutoWebhookSettings(
        { MIRA_AUTO_WEBHOOK: 'true', MIRA_PUBLIC_URL: 'https://mira.example.com' },
        '',
      ),
    { message: 'MIRA_AUTO_WEBHOOK=true requires GITLAB_WEBHOOK_SECRET' },
  );
});
