/**
 * Unit tests for GitLabClient.delete. A fake `fetch` is injected so there are
 * NO network calls.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { GitLabApiError } from './gitlab-api-error.ts';
import { GitLabClient } from './gitlab-client.ts';

const BASE = 'https://gitlab.example.com';
const TOKEN = 'test-token';

interface RecordedCall {
  url: string;
  method: string;
  token: string | null;
  contentType: string | null;
  body: string | undefined;
}

function urlOf(input: Parameters<typeof fetch>[0]): string {
  if (typeof input === 'string')
    return input;

  if (input instanceof URL)
    return input.href;

  return input.url;
}

function makeRecorder(handler: (call: RecordedCall, url: URL) => Response | Promise<Response>): {
  fetch: typeof fetch;
  calls: RecordedCall[];
} {
  const calls: RecordedCall[] = [];
  const fakeFetch: typeof fetch = (input, init) => {
    const url = new URL(urlOf(input));
    const call: RecordedCall = {
      url: url.href,
      method: init?.method ?? 'GET',
      token: new Headers(init?.headers).get('PRIVATE-TOKEN'),
      contentType: new Headers(init?.headers).get('Content-Type'),
      body: typeof init?.body === 'string'
        ? init.body
        : undefined,
    };
    calls.push(call);
    return Promise.resolve(handler(call, url));
  };
  return { fetch: fakeFetch, calls };
}

function clientWith(fetch: typeof globalThis.fetch): GitLabClient {
  return new GitLabClient(
    { baseUrl: BASE, token: TOKEN },
    { fetch, sleep: () => Promise.resolve() },
  );
}

void test('delete resolves undefined and sends DELETE with the token', async () => {
  const { fetch, calls } = makeRecorder(() => new Response(null, { status: 204 }));
  const client = clientWith(fetch);

  const result = await client.delete('projects/12/hooks/3');

  assert.equal(result, undefined);
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.method, 'DELETE');
  assert.equal(call.url, 'https://gitlab.example.com/api/v4/projects/12/hooks/3');
  assert.equal(call.token, TOKEN);
  assert.equal(call.body, undefined);
});

void test('delete rejects GitLabApiError when GitLab returns 404', async () => {
  const { fetch } = makeRecorder(() => new Response('nope', { status: 404 }));
  const client = clientWith(fetch);

  await assert.rejects(
    () => client.delete('projects/12/hooks/3'),
    (error: unknown) => {
      assert.ok(error instanceof GitLabApiError);
      assert.equal(error.status, 404);
      return true;
    },
  );
});
