/**
 * Unit tests for GitLabHookAdmin. A fake `fetch` is injected so there are
 * NO network calls.
 */
import assert from 'node:assert/strict';
import test from 'node:test';

import { GitLabClient } from './gitlab-client.ts';
import { GitLabHookAdmin } from './gitlab-hook-admin.ts';

const BASE = 'https://gitlab.example.com';
const TOKEN = 'test-token';
const HOOK_URL = 'https://mira.example.com/webhook';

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

function jsonResponse(body: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(body), {
    status: 200,
    headers: { 'content-type': 'application/json', ...headers },
  });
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

function adminWith(fetch: typeof globalThis.fetch): GitLabHookAdmin {
  const client = new GitLabClient(
    { baseUrl: BASE, token: TOKEN },
    { fetch, sleep: () => Promise.resolve() },
  );
  return new GitLabHookAdmin(client);
}

const EXPECTED_HOOK_BODY = {
  url: HOOK_URL,
  token: 'sekret',
  merge_requests_events: true,
  note_events: true,
  pipeline_events: true,
  push_events: false,
  enable_ssl_verification: true,
};

void test('listProjects requests member projects at the given access level', async () => {
  const { fetch, calls } = makeRecorder(() =>
    jsonResponse([{ id: 12, path_with_namespace: 'group/app', name: 'app' }]),
  );
  const admin = adminWith(fetch);

  const projects = await admin.listProjects(40);

  assert.deepEqual(projects, [{ id: 12, path: 'group/app' }]);
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  const url = new URL(call.url);
  assert.equal(url.pathname, '/api/v4/projects');
  assert.equal(url.searchParams.get('membership'), 'true');
  assert.equal(url.searchParams.get('min_access_level'), '40');
  assert.equal(url.searchParams.get('archived'), 'false');
  assert.equal(url.searchParams.get('simple'), 'true');
  assert.equal(url.searchParams.get('per_page'), '50');
  assert.equal(url.searchParams.get('page'), '1');
});

void test('listProjects follows pagination', async () => {
  let page = 0;
  const { fetch, calls } = makeRecorder(() => {
    page += 1;
    if (page === 1)
      return jsonResponse([{ id: 12, path_with_namespace: 'group/app', name: 'app' }], {
        'x-next-page': '2',
      });

    return jsonResponse([{ id: 13, path_with_namespace: 'group/other', name: 'other' }]);
  });
  const admin = adminWith(fetch);

  const projects = await admin.listProjects(40);

  assert.deepEqual(projects, [
    { id: 12, path: 'group/app' },
    { id: 13, path: 'group/other' },
  ]);
  assert.equal(calls.length, 2);
});

void test('listHooks maps GitLab hook fields to the port', async () => {
  const { fetch, calls } = makeRecorder(() =>
    jsonResponse([
      {
        id: 3,
        url: HOOK_URL,
        merge_requests_events: true,
        note_events: false,
        push_events: true,
        enable_ssl_verification: false,
        tag_push_events: true,
      },
    ]),
  );
  const admin = adminWith(fetch);

  const hooks = await admin.listHooks(12);

  assert.deepEqual(hooks, [
    {
      id: 3,
      url: HOOK_URL,
      mergeRequestsEvents: true,
      noteEvents: false,
      pipelineEvents: false,
      pushEvents: true,
      enableSslVerification: false,
    },
  ]);
  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  assert.equal(new URL(call.url).pathname, '/api/v4/projects/12/hooks');
});

void test('createHook posts the Mira hook body', async () => {
  const { fetch, calls } = makeRecorder(() => jsonResponse({ id: 3 }));
  const admin = adminWith(fetch);

  await admin.createHook(12, { url: HOOK_URL, token: 'sekret' });

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.method, 'POST');
  assert.equal(new URL(call.url).pathname, '/api/v4/projects/12/hooks');
  assert.deepEqual(JSON.parse(call.body ?? ''), EXPECTED_HOOK_BODY);
});

void test('updateHook puts the same body', async () => {
  const { fetch, calls } = makeRecorder(() => jsonResponse({ id: 3 }));
  const admin = adminWith(fetch);

  await admin.updateHook(12, 3, { url: HOOK_URL, token: 'sekret' });

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.method, 'PUT');
  assert.equal(new URL(call.url).pathname, '/api/v4/projects/12/hooks/3');
  assert.deepEqual(JSON.parse(call.body ?? ''), EXPECTED_HOOK_BODY);
});

void test('deleteHook sends DELETE for that hook', async () => {
  const { fetch, calls } = makeRecorder(() => new Response(null, { status: 204 }));
  const admin = adminWith(fetch);

  await admin.deleteHook(12, 3);

  assert.equal(calls.length, 1);
  const call = calls[0];
  assert.ok(call);
  assert.equal(call.method, 'DELETE');
  assert.equal(new URL(call.url).pathname, '/api/v4/projects/12/hooks/3');
});
