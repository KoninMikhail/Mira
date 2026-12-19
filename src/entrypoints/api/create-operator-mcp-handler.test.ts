/** Operator MCP HTTP handler. Loopback only; the webhook server is not started. */
import assert from 'node:assert/strict';
import http from 'node:http';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type { OperatorMcpDeps, PolicyConfig } from '../../adapters/operator/mcp/deps.ts';
import { createOperatorMcpHandler } from './create-operator-mcp-handler.ts';
import { createWebhookServer } from './server.ts';

const STORED_POLICY = { defaults: { strictness: 'balanced' } } as PolicyConfig;

const SECRET = 'sk-live-do-not-echo';
const ADMIN_TOKEN = 'admin-token-value';

function deps(
  overrides: {
    status?: Partial<OperatorMcpDeps['status']>;
    editor?: Partial<OperatorMcpDeps['editor']>;
    livePolicy?: Partial<OperatorMcpDeps['livePolicy']>;
    secrets?: OperatorMcpDeps['secrets'];
  } = {},
): OperatorMcpDeps {
  return {
    status: {
      listReviews: () => [
        {
          projectId: 'group/app',
          mrIid: 7,
          headSha: 'abc123',
          promptVersion: 'review.v1',
          partitionVersion: 'single',
          verdict: 'ok',
          summary: 'clean',
          createdAt: '2026-12-15T00:00:00.000Z',
        },
      ],
      getReview: () => Promise.resolve(undefined),
      listFindings: () => [],
      listIgnores: () => [],
      ...overrides.status,
    },
    editor: {
      readPolicy: () => STORED_POLICY,
      writePolicy: (config) => config,
      ...overrides.editor,
    },
    livePolicy: {
      current: () => STORED_POLICY,
      replace: () => {},
      ...overrides.livePolicy,
    },
    secrets: overrides.secrets ?? (() => ({ LLM_API_KEY: 'set' })),
  };
}

function listen(
  adminToken: string,
  operatorDeps: OperatorMcpDeps,
): Promise<{ port: number; close: () => Promise<void> }> {
  const handler = createOperatorMcpHandler({ adminToken, deps: operatorDeps });
  const server = http.createServer((req, res) => {
    void handler(req, res);
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      resolve({
        port: address.port,
        close: () =>
          new Promise((done, reject) => {
            server.close((err) => (err
              ? reject(err)
              : done()));
          }),
      });
    });
  });
}

function request(
  port: number,
  options: {
    method?: string;
    path?: string;
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ status: number; body: string }> {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port,
        path: options.path ?? '/mcp',
        method: options.method ?? 'POST',
        headers: options.headers,
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on('data', (chunk: Buffer | string) => {
          chunks.push(typeof chunk === 'string'
            ? Buffer.from(chunk)
            : chunk);
        });
        res.on('end', () => {
          resolve({
            status: res.statusCode ?? 0,
            body: Buffer.concat(chunks).toString('utf8'),
          });
        });
      },
    );
    req.on('error', reject);
    if (options.body !== undefined)
      req.write(options.body);
    req.end();
  });
}

async function connectClient(port: number, adminToken: string): Promise<Client> {
  const headers = adminToken === ''
    ? undefined
    : { authorization: `Bearer ${adminToken}` };
  const transport = new StreamableHTTPClientTransport(
    new URL(`http://127.0.0.1:${String(port)}/mcp`),
    !headers
      ? {}
      : { requestInit: { headers } },
  );
  const client = new Client({ name: 'operator-http-test', version: '0.0.0' });
  await client.connect(transport);
  return client;
}

function isTextBlock(block: unknown): block is { text: string } {
  if (typeof block !== 'object' || !block)
    return false;

  return 'text' in block && typeof block.text === 'string';
}

async function callText(
  client: Client,
  name: string,
  args?: Record<string, unknown>,
): Promise<{ isError: boolean; text: string }> {
  const result = await client.callTool(!args
    ? { name }
    : { name, arguments: args });
  const record = result as { isError?: boolean; content?: unknown };
  let text = '';

  if (Array.isArray(record.content))
    for (const block of record.content) if (isTextBlock(block))
      text = block.text;

  return { isError: record.isError === true, text };
}

void test('missing admin token is 401 and the body does not include the token', async () => {
  const { port, close } = await listen(ADMIN_TOKEN, deps());
  try {
    const missing = await request(port, { body: '{}' });
    assert.equal(missing.status, 401);
    assert.equal(missing.body.includes(ADMIN_TOKEN), false);

    const wrong = await request(port, {
      headers: { authorization: 'Bearer wrong-token' },
      body: '{}',
    });
    assert.equal(wrong.status, 401);
    assert.equal(wrong.body.includes(ADMIN_TOKEN), false);
  } finally {
    await close();
  }
});

void test('empty admin token allows a loopback initialize', async () => {
  const { port, close } = await listen('', deps());
  try {
    const res = await request(port, {
      headers: {
        accept: 'application/json, text/event-stream',
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: {
          protocolVersion: '2025-03-26',
          capabilities: {},
          clientInfo: { name: 'loopback-test', version: '0.0.0' },
        },
      }),
    });
    assert.equal(res.status, 200);
    assert.equal(res.body.includes('mira-operator'), true);
    assert.equal(res.body.includes(SECRET), false);
  } finally {
    await close();
  }
});

void test('list_reviews over streamable HTTP returns the fake rows', async () => {
  const { port, close } = await listen('', deps());
  try {
    const client = await connectClient(port, '');
    try {
      const result = await callText(client, 'list_reviews');
      assert.equal(result.isError, false);
      assert.deepEqual(JSON.parse(result.text), [
        {
          projectId: 'group/app',
          headSha: 'abc123',
          promptVersion: 'review.v1',
          partitionVersion: 'single',
          verdict: 'ok',
          summary: 'clean',
          createdAt: '2026-12-15T00:00:00.000Z',
          mrIid: 7,
        },
      ]);
    } finally {
      await client.close();
    }
  } finally {
    await close();
  }
});

void test('write_policy over HTTP calls replace and a validation error does not', async () => {
  const replaced: unknown[] = [];
  let fail = false;
  const { port, close } = await listen(
    ADMIN_TOKEN,
    deps({
      editor: {
        writePolicy: (config) => {
          if (fail)
            throw new Error('invalid strictness');

          return { normalized: config } as unknown as PolicyConfig;
        },
      },
      livePolicy: {
        replace: (next) => {
          replaced.push(next);
        },
      },
    }),
  );
  try {
    const client = await connectClient(port, ADMIN_TOKEN);
    try {
      const config = { defaults: { strictness: 'strict' } };
      const ok = await callText(client, 'write_policy', { config });
      assert.equal(ok.isError, false);
      assert.deepEqual(replaced, [{ normalized: config }]);

      fail = true;
      const denied = await callText(client, 'write_policy', { config: { defaults: {} } });
      assert.equal(denied.isError, true);
      assert.equal(denied.text.includes('invalid strictness'), true);
      assert.equal(replaced.length, 1);
    } finally {
      await client.close();
    }
  } finally {
    await close();
  }
});

void test('webhook server answers 404 on /mcp until the operator handler is wired', async () => {
  const server = createWebhookServer({
    secret: 'wh',
    policyFor: () => {
      throw new Error('unused');
    },
    enqueue: () => {},
  });
  const port = await new Promise<number>((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      assert.ok(address && typeof address === 'object');
      resolve(address.port);
    });
  });

  try {
    const missing = await request(port, { path: '/mcp' });
    assert.equal(missing.status, 404);

    const wired = createWebhookServer({
      secret: 'wh',
      policyFor: () => {
        throw new Error('unused');
      },
      enqueue: () => {},
      adminToken: ADMIN_TOKEN,
      operatorMcp: createOperatorMcpHandler({ adminToken: ADMIN_TOKEN, deps: deps() }),
    });
    const wiredPort = await new Promise<number>((resolve) => {
      wired.listen(0, '127.0.0.1', () => {
        const address = wired.address();
        assert.ok(address && typeof address === 'object');
        resolve(address.port);
      });
    });

    try {
      const denied = await request(wiredPort, { path: '/mcp' });
      assert.equal(denied.status, 401);
    } finally {
      await new Promise<void>((resolve, reject) => {
        wired.close((err) => (err
          ? reject(err)
          : resolve()));
      });
    }
  } finally {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err
        ? reject(err)
        : resolve()));
    });
  }
});

void test('secrets_status over HTTP never echoes a secret value', async () => {
  const { port, close } = await listen(
    ADMIN_TOKEN,
    deps({
      secrets: () =>
        ({
          LLM_API_KEY: 'set',
          GITLAB_TOKEN: SECRET,
        }) as unknown as Record<string, 'set' | 'missing'>,
    }),
  );
  try {
    const client = await connectClient(port, ADMIN_TOKEN);
    try {
      const result = await callText(client, 'secrets_status');
      assert.equal(result.isError, false);
      assert.equal(result.text.includes(SECRET), false);
      assert.deepEqual(JSON.parse(result.text), { LLM_API_KEY: 'set' });
    } finally {
      await client.close();
    }
  } finally {
    await close();
  }
});
