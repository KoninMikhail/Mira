/** Unit tests for the webhook HTTP receiver, including admin secret routes. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { RotatableKey, SecretPatch, SecretPresence } from '../../config/runtime-secrets.ts';
import type { ProjectPolicy } from '../../core/policy/types.ts';
import type { AdminSecretsSurface } from './admin-secrets-surface.ts';
import { createWebhookServer } from './server.ts';

const NOW = new Date('2026-06-21T12:00:00.000Z');
const now = (): Date => NOW;

function testPolicy(overrides: Partial<ProjectPolicy['reviewOn']> = {}): ProjectPolicy {
  return {
    reviewOn: {
      open: true,
      ready: true,
      push: false,
      reopen: true,
      manual: true,
      ...overrides,
    },
    strictness: 'balanced',
    ignoredGlobs: [],
    decomposition: { mode: 'single' },
    model: 'cursor-grok-4.6-high-fast',
    locale: 'ru',
  };
}

function mrPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object_kind: 'merge_request',
    project: { id: 42, path_with_namespace: 'group/app' },
    object_attributes: {
      iid: 7,
      action: 'open',
      state: 'opened',
      work_in_progress: false,
      source_branch: 'feature/x',
      target_branch: 'main',
      title: 'Test MR',
      last_commit: { id: 'sha-open-1' },
    },
    ...overrides,
  };
}

void test('pipeline hooks only wake watches; MR updates wake even when push reviews are off', async () => {
  const wakes: unknown[] = [];
  const server = createWebhookServer({
    secret: 'token',
    policyFor: testPolicy.bind(null, {}),
    enqueue: () => assert.fail('no new review'),
    onReadiness: async (event) => {
      wakes.push([event.kind, event.projectId, event.mrIid, event.headSha]);
    },
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const post = async (event: string, body: unknown, token = 'token') => {
    const response = await fetch(`http://127.0.0.1:${String(addr.port)}/webhook`, {
      method: 'POST',
      headers: { 'x-gitlab-event': event, 'x-gitlab-token': token },
      body: JSON.stringify(body),
    });
    return response.status;
  };
  const pipeline = {
    object_kind: 'pipeline',
    project: { path_with_namespace: 'group/app' },
    object_attributes: { sha: 'sha1', status: 'success' },
    merge_request: { iid: 7 },
  };
  try {
    assert.equal(await post('Pipeline Hook', pipeline, 'wrong'), 401);
    assert.equal(await post('Pipeline Hook', { ...pipeline, object_attributes: {} }), 204);
    assert.equal(await post('Pipeline Hook', pipeline), 202);
    assert.equal(await post('Pipeline Hook', { ...pipeline, merge_request: null }), 202);
    assert.equal(
      await post(
        'Merge Request Hook',
        mrPayload({
          object_attributes: {
            iid: 7,
            action: 'update',
            oldrev: 'sha1',
            last_commit: { id: 'sha2' },
          },
        }),
      ),
      202,
    );
    assert.deepEqual(wakes, [
      ['pipeline', 'group/app', 7, 'sha1'],
      ['pipeline', 'group/app', undefined, 'sha1'],
      ['mr', 'group/app', 7, 'sha2'],
    ]);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

void test('webhook server rejects bad token with 401', async () => {
  const enqueued: unknown[] = [];
  const server = createWebhookServer({
    secret: 'top-secret',
    policyFor: () => testPolicy(),
    enqueue: (job) => {
      enqueued.push(job);
    },
    now,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gitlab-event': 'Merge Request Hook',
        'x-gitlab-token': 'wrong',
      },
      body: JSON.stringify(mrPayload()),
    });
    assert.equal(res.status, 401);
    assert.equal(enqueued.length, 0);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

void test('webhook server enqueues MR job and responds 202', async () => {
  const enqueued: unknown[] = [];
  const server = createWebhookServer({
    secret: 'top-secret',
    policyFor: () => testPolicy(),
    enqueue: (job) => {
      enqueued.push(job);
    },
    now,
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gitlab-event': 'Merge Request Hook',
        'x-gitlab-token': 'top-secret',
      },
      body: JSON.stringify(mrPayload()),
    });
    assert.equal(res.status, 202);
    assert.equal(enqueued.length, 1);
    assert.deepEqual(enqueued[0], {
      projectId: 'group/app',
      mrIid: 7,
      headSha: 'sha-open-1',
      trigger: 'open',
      enqueuedAt: NOW.toISOString(),
    });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

void test('webhook server healthz returns ok', async () => {
  const server = createWebhookServer({
    secret: '',
    policyFor: () => testPolicy(),
    enqueue: () => {},
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  const port = addr.port;

  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/healthz`);
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { status: 'ok' });
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
});

const NOTE_PAYLOAD = {
  object_kind: 'note',
  project: { id: 42, path_with_namespace: 'group/app' },
  object_attributes: {
    id: 1,
    note: '@mira review',
    noteable_type: 'MergeRequest',
    discussion_id: 'd1',
  },
  merge_request: { iid: 7, last_commit: { id: 'sha-open-1' } },
  user: { username: 'alice' },
};

async function postHook(options: {
  isMember: (projectId: string) => boolean | undefined;
  token: string;
  event: string;
  body: Record<string, unknown>;
}): Promise<{
  status: number;
  enqueued: unknown[];
  notes: number;
  logs: Array<[string, Record<string, unknown> | undefined]>;
}> {
  const enqueued: unknown[] = [];
  let notes = 0;
  const logs: Array<[string, Record<string, unknown> | undefined]> = [];
  const server = createWebhookServer({
    secret: 'top-secret',
    policyFor: () => testPolicy(),
    enqueue: (job) => {
      enqueued.push(job);
    },
    onNote: () => {
      notes += 1;
    },
    now,
    isMember: options.isMember,
    logger: {
      info: (msg, fields) => {
        logs.push([msg, fields]);
      },
      warn: () => {},
      error: () => {},
    },
  });

  await new Promise<void>((resolve) => server.listen(0, resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');

  try {
    const res = await fetch(`http://127.0.0.1:${String(addr.port)}/webhook`, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-gitlab-event': options.event,
        'x-gitlab-token': options.token,
      },
      body: JSON.stringify(options.body),
    });
    return { status: res.status, enqueued, notes, logs };
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

void test('webhook server drops an MR from a project the bot left', async () => {
  const result = await postHook({
    isMember: () => false,
    token: 'top-secret',
    event: 'Merge Request Hook',
    body: mrPayload(),
  });
  assert.equal(result.status, 204);
  assert.equal(result.enqueued.length, 0);
  assert.deepEqual(result.logs, [['webhook.orphan', { project: 'group/app', kind: 'mr' }]]);
});

/** Fail-open: no listing yet, so membership is unknown. */
function unknownMember(_projectId: string): boolean | undefined {
  const box: { member?: boolean } = {};
  return box.member;
}

void test('webhook server accepts an MR when membership is still unknown', async () => {
  const result = await postHook({
    isMember: unknownMember,
    token: 'top-secret',
    event: 'Merge Request Hook',
    body: mrPayload(),
  });
  assert.equal(result.status, 202);
  assert.equal(result.enqueued.length, 1);
});

void test('webhook server accepts an MR from a member project', async () => {
  const result = await postHook({
    isMember: (id) => id === 'group/app',
    token: 'top-secret',
    event: 'Merge Request Hook',
    body: mrPayload(),
  });
  assert.equal(result.status, 202);
  assert.equal(result.enqueued.length, 1);
});

void test('webhook server drops a note from a project the bot left', async () => {
  const result = await postHook({
    isMember: () => false,
    token: 'top-secret',
    event: 'Note Hook',
    body: NOTE_PAYLOAD,
  });
  assert.equal(result.status, 204);
  assert.equal(result.notes, 0);
  assert.deepEqual(result.logs, [['webhook.orphan', { project: 'group/app', kind: 'note' }]]);
});

void test('webhook server still rejects a bad token before the membership check', async () => {
  const result = await postHook({
    isMember: () => false,
    token: 'wrong',
    event: 'Merge Request Hook',
    body: mrPayload(),
  });
  assert.equal(result.status, 401);
  assert.equal(result.enqueued.length, 0);
  assert.deepEqual(result.logs, []);
});

function memorySecrets(initial?: Partial<SecretPresence>): AdminSecretsSurface & {
  applied: SecretPatch[];
  reloads: number;
} {
  const presence: SecretPresence = {
    GITLAB_TOKEN: 'set',
    ...initial,
  };
  const applied: SecretPatch[] = [];
  return {
    applied,
    reloads: 0,
    status: () => ({ ...presence }),
    apply: (patch) => {
      applied.push(patch);
      return Promise.resolve(Object.keys(patch) as RotatableKey[]);
    },
    reload: function reload() {
      this.reloads += 1;
      return Promise.resolve(['GITLAB_TOKEN'] as RotatableKey[]);
    },
  };
}

async function listen(
  secrets?: AdminSecretsSurface,
  adminToken?: string,
): Promise<{ port: number; close: () => Promise<void> }> {
  const server = createWebhookServer({
    secret: '',
    policyFor: () => testPolicy(),
    enqueue: () => {},
    ...(secrets
      ? { secrets }
      : {}),
    ...(adminToken !== undefined
      ? { adminToken }
      : {}),
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  assert.ok(addr && typeof addr === 'object');
  return {
    port: addr.port,
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

void test('GET /admin/secrets returns presence and never values', async () => {
  const secrets = memorySecrets();
  const { port, close } = await listen(secrets);
  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`);
    assert.equal(res.status, 200);
    const body = (await res.json()) as Record<string, string>;
    assert.deepEqual(body, { GITLAB_TOKEN: 'set' });
    assert.equal(JSON.stringify(body).includes('secret'), false);
  } finally {
    await close();
  }
});

void test('PUT /admin/secrets applies one GITLAB_TOKEN string from loopback without admin token', async () => {
  const secrets = memorySecrets();
  const { port, close } = await listen(secrets);
  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ GITLAB_TOKEN: 'key_live' }),
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { updated: ['GITLAB_TOKEN'] });
    assert.deepEqual(secrets.applied, [{ GITLAB_TOKEN: 'key_live' }]);
  } finally {
    await close();
  }
});

void test('PUT /admin/secrets rejects LLM_API_KEY', async () => {
  const secrets = memorySecrets();
  const { port, close } = await listen(secrets);
  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ LLM_API_KEY: 'x' }),
    });
    assert.equal(res.status, 400);
    assert.deepEqual(await res.json(), { error: 'unknown key: LLM_API_KEY' });
    assert.deepEqual(secrets.applied, []);
  } finally {
    await close();
  }
});

void test('PUT /admin/secrets requires the admin token when configured', async () => {
  const secrets = memorySecrets();
  const { port, close } = await listen(secrets, 'admin-secret');
  try {
    const denied = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`, {
      method: 'PUT',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ GITLAB_TOKEN: 'nope' }),
    });
    assert.equal(denied.status, 401);

    const ok = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`, {
      method: 'PUT',
      headers: {
        'content-type': 'application/json',
        authorization: 'Bearer admin-secret',
      },
      body: JSON.stringify({ GITLAB_TOKEN: 'gl' }),
    });
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { updated: ['GITLAB_TOKEN'] });
  } finally {
    await close();
  }
});

void test('POST /admin/secrets/reload re-reads the env file', async () => {
  const secrets = memorySecrets();
  const { port, close } = await listen(secrets);
  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets/reload`, {
      method: 'POST',
    });
    assert.equal(res.status, 200);
    assert.deepEqual(await res.json(), { updated: ['GITLAB_TOKEN'] });
    assert.equal(secrets.reloads, 1);
  } finally {
    await close();
  }
});

void test('GET /admin/secrets is 404 when the handler is not wired', async () => {
  const { port, close } = await listen();
  try {
    const res = await fetch(`http://127.0.0.1:${String(port)}/admin/secrets`);
    assert.equal(res.status, 404);
  } finally {
    await close();
  }
});
