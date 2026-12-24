/** Unit tests for GitLabCiReader. Fake fetch — no network. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { GitLabCiReader } from './gitlab-ci-reader.ts';

const BASE = 'https://gitlab.example.com';
const TOKEN = 'test-token';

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

void test('getPresenceSnapshot: description + newest SHA pipeline jobs; skips other SHAs', async () => {
  const fakeFetch: typeof fetch = (input) => {
    const url = urlOf(input);
    const parsed = new URL(url);

    if (parsed.pathname.endsWith('/merge_requests/7') && !parsed.pathname.includes('/pipelines'))
      return Promise.resolve(jsonResponse({ description: 'See /cards/99' }));

    if (parsed.pathname.endsWith('/merge_requests/7/pipelines'))
      return Promise.resolve(
        jsonResponse([
          { id: 10, sha: 'old-sha' },
          { id: 11, sha: 'head-sha' },
          { id: 12, sha: 'head-sha' },
        ]),
      );

    if (parsed.pathname.endsWith('/pipelines/12/jobs'))
      return Promise.resolve(
        jsonResponse([
          {
            id: 1,
            name: 'test',
            status: 'success',
            when: 'on_success',
            allow_failure: false,
          },
          {
            id: 2,
            name: 'deploy',
            status: 'manual',
            when: 'manual',
            allow_failure: true,
          },
        ]),
      );

    return Promise.reject(new Error(`unexpected url: ${url}`));
  };

  const reader = GitLabCiReader.fromConfig(
    { baseUrl: BASE, token: TOKEN },
    { fetch: fakeFetch, perPage: 50 },
  );
  const snap = await reader.getPresenceSnapshot('group/app', 7, 'head-sha');

  assert.equal(snap.description, 'See /cards/99');
  assert.equal(snap.jobs.length, 2);
  assert.deepEqual(snap.jobs[0], {
    id: 1,
    name: 'test',
    status: 'success',
    when: 'on_success',
    allowFailure: false,
  });
  assert.deepEqual(snap.jobs[1], {
    id: 2,
    name: 'deploy',
    status: 'manual',
    when: 'manual',
    allowFailure: true,
  });
});

void test('getPresenceSnapshot: no matching pipeline → empty jobs', async () => {
  const fakeFetch: typeof fetch = (input) => {
    const url = urlOf(input);
    const parsed = new URL(url);

    if (parsed.pathname.endsWith('/merge_requests/3') && !parsed.pathname.includes('/pipelines'))
      return Promise.resolve(jsonResponse({ description: null }));

    if (parsed.pathname.endsWith('/merge_requests/3/pipelines'))
      return Promise.resolve(jsonResponse([{ id: 1, sha: 'other' }]));

    return Promise.reject(new Error(`unexpected url: ${url}`));
  };

  const reader = GitLabCiReader.fromConfig({ baseUrl: BASE, token: TOKEN }, { fetch: fakeFetch });
  const snap = await reader.getPresenceSnapshot('group/app', 3, 'head-sha');
  assert.equal(snap.description, '');
  assert.deepEqual(snap.jobs, []);
});

void test('current merged result uses its synthetic SHA; bridges and conflicts are visible', async () => {
  const fakeFetch: typeof fetch = async (input) => {
    const path = new URL(urlOf(input)).pathname;
    if (path.endsWith('/merge_requests/7'))
      return jsonResponse({
        sha: 'source',
        state: 'opened',
        detailed_merge_status: 'conflict',
        has_conflicts: true,
        head_pipeline: {
          id: 42,
          status: 'running',
          sha: 'synthetic',
          ref: 'refs/merge-requests/7/merge',
          source: 'merge_request_event',
        },
      });
    if (path.endsWith('/pipelines/42/jobs'))
      return jsonResponse([{ id: 1, name: 'test', status: 'success' }]);
    if (path.endsWith('/pipelines/42/bridges'))
      return jsonResponse([{ id: 2, name: 'child', status: 'running' }]);
    throw new Error(path);
  };
  const reader = GitLabCiReader.fromConfig({ baseUrl: BASE, token: TOKEN }, { fetch: fakeFetch });
  const snapshot = await reader.getPresenceSnapshot('group/app', 7, 'source');
  assert.equal(snapshot.pipelineId, 42);
  assert.equal(snapshot.mergeStatus, 'conflict');
  assert.equal(snapshot.hasConflicts, true);
  assert.deepEqual(
    snapshot.jobs.map((job) => job.status),
    ['success', 'running'],
  );
  const stale = await reader.getPresenceSnapshot('group/app', 7, 'previous');
  assert.equal(stale.headSha, 'source');
  assert.equal(stale.pipelineId, undefined);
});

void test('a CI API failure preserves the MR status instead of claiming no CI', async () => {
  const reader = GitLabCiReader.fromConfig(
    { baseUrl: BASE, token: TOKEN },
    {
      fetch: async (input) =>
        urlOf(input).includes('/pipelines')
          ? new Response(null, { status: 403 })
          : jsonResponse({ sha: 'abc', detailed_merge_status: 'checking' }),
    },
  );
  const snapshot = await reader.getPresenceSnapshot('group/app', 7, 'abc');
  assert.equal(snapshot.ciUnavailable, true);
  assert.equal(snapshot.mergeStatus, 'checking');
});

void test('a closed MR still loads CI jobs for the requested SHA', async () => {
  const fakeFetch: typeof fetch = (input) => {
    const parsed = new URL(urlOf(input));
    if (parsed.pathname.endsWith('/merge_requests/7') && !parsed.pathname.includes('/pipelines'))
      return Promise.resolve(
        jsonResponse({ sha: 'head-sha', state: 'closed', description: 'done' }),
      );
    if (parsed.pathname.endsWith('/merge_requests/7/pipelines'))
      return Promise.resolve(jsonResponse([{ id: 12, sha: 'head-sha', status: 'success' }]));
    if (parsed.pathname.endsWith('/pipelines/12/jobs'))
      return Promise.resolve(
        jsonResponse([{ id: 1, name: 'test', status: 'success', when: 'on_success' }]),
      );
    return Promise.reject(new Error(`unexpected url: ${urlOf(input)}`));
  };
  const reader = GitLabCiReader.fromConfig({ baseUrl: BASE, token: TOKEN }, { fetch: fakeFetch });
  const snap = await reader.getPresenceSnapshot('group/app', 7, 'head-sha');
  assert.equal(snap.state, 'closed');
  assert.equal(snap.jobs.length, 1);
  assert.equal(snap.jobs[0]?.status, 'success');
});

void test('getJobTrace: fetches plain-text job log', async () => {
  const fakeFetch: typeof fetch = (input) => {
    const url = urlOf(input);
    const parsed = new URL(url);

    if (parsed.pathname.endsWith('/jobs/42/trace'))
      return Promise.resolve(
        new Response('FAIL boom', { status: 200, headers: { 'content-type': 'text/plain' } }),
      );

    return Promise.reject(new Error(`unexpected url: ${url}`));
  };

  const reader = GitLabCiReader.fromConfig({ baseUrl: BASE, token: TOKEN }, { fetch: fakeFetch });
  const trace = await reader.getJobTrace('group/app', 42);
  assert.equal(trace, 'FAIL boom');
});
