/** Test the public route on the real HTTP listener and the normalized GitLab intake. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { Dataset } from '../../../core/analytics/types.ts';
import { defaultProjectPolicy } from '../../../core/policy/index.ts';
import { parseWebhookEvent } from '../parse-webhook-event.ts';
import { createWebhookServer } from '../server.ts';
import { webhookFacts } from './webhook-facts.ts';

void test('export requires scoped credentials even on loopback; files and dashboard are usable', async (t) => {
  const queried: Dataset[] = [];
  const server = createWebhookServer({
    secret: 'hook',
    enqueue: () => {},
    policyFor: () => defaultProjectPolicy,
    analytics: {
      token: 'read',
      peopleToken: 'people',
      projects: ['org/app'],
      rows: async (dataset) => {
        queried.push(dataset);
        return [
          {
            project: '=test',
            period_start: '2026-03-01',
            mr: 2,
            avg_review_seconds: 95,
            stuck_reviews: 2,
            avg_queue_depth: 0.5,
          },
        ];
      },
    },
  });
  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => new Promise<void>((r) => server.close(() => r())));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;
  const get = (query: string, key = 'read') =>
    fetch(`${base}/api/v1/analytics/export?${query}`, {
      headers: { authorization: `Bearer ${key}` },
    });
  const dashboard = await fetch(`${base}/analytics`);
  const html = await dashboard.text();
  assert.match(html, /Download Excel/);
  assert.match(html, /avg_queue_depth/);
  assert.equal((await get('token=read', '')).status, 401);
  assert.equal((await get('dataset=participants')).status, 403);
  assert.equal((await get('project=another/app')).status, 403);
  assert.equal((await get('from=bad')).status, 400);
  assert.deepEqual(queried, []);
  const csv = await get('format=csv');
  assert.match(csv.headers.get('content-disposition') ?? '', /\.csv/);
  const text = await csv.text();
  assert.match(text, /"'=test"/);
  assert.match(text, /avg_review_seconds/);
  assert.match(text, /stuck_reviews/);
  assert.match(text, /avg_queue_depth/);
  assert.match(text, /"0.5"/);
  assert.equal((await get('format=json&dataset=participants', 'people')).status, 200);
  queried.length = 0;
  const excel = await get('format=xlsx');
  assert.equal(
    Buffer.from(await excel.arrayBuffer())
      .subarray(0, 2)
      .toString(),
    'PK',
  );
  assert.deepEqual(queried, ['summary', 'trends', 'findings']);
});

void test('note calls require real addressed human create events and preserve event time and user ID', () => {
  const now = new Date('2026-12-01T10:00:00Z');
  const payload = {
    object_kind: 'note',
    project: { path_with_namespace: 'group/app' },
    user: { id: 5, username: 'alice' },
    merge_request: { iid: 3, author_id: 12, last_commit: { id: 'sha' } },
    object_attributes: {
      id: 7,
      noteable_type: 'MergeRequest',
      note: '@mira review',
      created_at: '2026-12-01T09:00:00Z',
    },
  };
  const event = parseWebhookEvent('Note Hook', payload);
  assert.ok(event?.kind === 'note');
  const facts = webhookFacts(event, payload, false, 'mira', now);
  assert.deepEqual(
    facts.map((f) => [f.kind, f.actor]),
    [
      ['owner', '12'],
      ['call', '5'],
    ],
  );
  assert.equal(facts[1]?.at, '2026-12-01T09:00:00.000Z');
  for (const overrides of [
    { system: true },
    { action: 'update' },
    { body: 'unrelated' },
    { body: '`@mira review`' },
  ])
    assert.deepEqual(
      webhookFacts({ ...event, ...overrides }, payload, false, 'mira', now).map((f) => f.kind),
      ['owner'],
    );
  assert.deepEqual(
    webhookFacts(
      event,
      { ...payload, user: { ...payload.user, bot: true } },
      false,
      'mira',
      now,
    ).map((f) => f.kind),
    ['owner'],
  );
});
