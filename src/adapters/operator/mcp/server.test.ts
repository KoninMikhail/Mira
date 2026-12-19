/** Operator MCP tools against in-memory fakes. No HTTP server and no model call. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';

import type { OperatorMcpDeps, PolicyConfig } from './deps.ts';
import { createOperatorMcpServer } from './server.ts';
import type { ReviewStatusFilter } from './types.ts';

const SECRET = 'sk-live-do-not-echo';
const STORED_POLICY = { defaults: { strictness: 'balanced' } } as PolicyConfig;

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
      listReviews: () => [],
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
    secrets: overrides.secrets ?? (() => ({ LLM_API_KEY: 'missing' })),
  };
}

async function withClient(operatorDeps: OperatorMcpDeps): Promise<{
  client: Client;
  close: () => Promise<void>;
}> {
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const mcp = createOperatorMcpServer(operatorDeps);
  await mcp.connect(serverTransport);
  const client = new Client({ name: 'operator-test', version: '0.0.0' });
  await client.connect(clientTransport);
  return {
    client,
    close: async () => {
      await client.close();
      await mcp.close();
    },
  };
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

void test('registers only the operator tools', async () => {
  const { client, close } = await withClient(deps());
  try {
    const listed = await client.listTools();
    assert.deepEqual(listed.tools.map((tool) => tool.name).sort(), [
      'get_review',
      'list_findings',
      'list_ignores',
      'list_reviews',
      'read_policy',
      'secrets_status',
      'write_policy',
    ]);
  } finally {
    await close();
  }
});

void test('list_reviews returns stored rows and drops diff, prompt, and secret fields', async () => {
  let filter: ReviewStatusFilter | undefined;
  const { client, close } = await withClient(
    deps({
      status: {
        listReviews: (next) => {
          filter = next;
          return [
            {
              projectId: 'group/app',
              mrIid: 4,
              headSha: 'abc123',
              promptVersion: 'review.v1',
              partitionVersion: 'single',
              verdict: 'risks',
              summary: 'one issue',
              createdAt: '2026-12-15T00:00:00.000Z',
              diff: 'DIFF-BODY-SECRET',
              prompt: 'PROMPT-TO-MODEL',
              token: SECRET,
              findings: [
                {
                  filePath: 'src/a.ts',
                  message: 'null deref',
                  severity: 'major',
                  category: 'bug',
                  fingerprint: 'fp1',
                  lineStart: 10,
                  lineEnd: 12,
                  rationale: 'RATIONALE-NOT-A-STORED-FIELD',
                },
              ],
            },
          ];
        },
      },
    }),
  );
  try {
    const result = await callText(client, 'list_reviews', { projectId: 'group/app', limit: 50 });
    assert.equal(result.isError, false);
    assert.equal(result.text.includes('DIFF-BODY-SECRET'), false);
    assert.equal(result.text.includes('PROMPT-TO-MODEL'), false);
    assert.equal(result.text.includes(SECRET), false);
    assert.equal(result.text.includes('RATIONALE-NOT-A-STORED-FIELD'), false);
    assert.deepEqual(JSON.parse(result.text), [
      {
        projectId: 'group/app',
        headSha: 'abc123',
        promptVersion: 'review.v1',
        partitionVersion: 'single',
        verdict: 'risks',
        summary: 'one issue',
        createdAt: '2026-12-15T00:00:00.000Z',
        mrIid: 4,
        findings: [
          {
            filePath: 'src/a.ts',
            message: 'null deref',
            severity: 'major',
            category: 'bug',
            fingerprint: 'fp1',
            lineStart: 10,
            lineEnd: 12,
          },
        ],
      },
    ]);
    assert.equal(filter?.limit, 50);
    assert.equal(filter?.projectId, 'group/app');
  } finally {
    await close();
  }
});

void test('list_reviews caps the result at 100', async () => {
  const rows = Array.from({ length: 101 }, (_unused, index) => ({
    projectId: 'group/app',
    mrIid: index + 1,
    headSha: 'abc',
    promptVersion: 'v1',
    partitionVersion: 'p1',
    verdict: 'ok',
    summary: 's',
    createdAt: '2026-01-01T00:00:00.000Z',
  }));
  let filter: ReviewStatusFilter | undefined;
  const { client, close } = await withClient(
    deps({
      status: {
        listReviews: (next) => {
          filter = next;
          return rows;
        },
      },
    }),
  );
  try {
    const result = await callText(client, 'list_reviews', { limit: 500 });
    assert.equal(result.isError, false);
    assert.equal((JSON.parse(result.text) as unknown[]).length, 100);
    assert.equal(filter?.limit, 100);
  } finally {
    await close();
  }
});

void test('write_policy applies the editor result in memory', async () => {
  const replaced: unknown[] = [];
  const { client, close } = await withClient(
    deps({
      editor: {
        writePolicy: (config) => ({ normalized: config }) as unknown as PolicyConfig,
      },
      livePolicy: {
        replace: (next) => {
          replaced.push(next);
        },
      },
    }),
  );
  try {
    const config = { defaults: { strictness: 'strict' } };
    const result = await callText(client, 'write_policy', { config });
    assert.equal(result.isError, false);
    assert.deepEqual(JSON.parse(result.text), { ok: true });
    assert.deepEqual(replaced, [{ normalized: config }]);
  } finally {
    await close();
  }
});

void test('get_review returns the stored review and findings without the diff', async () => {
  const { client, close } = await withClient(
    deps({
      status: {
        getReview: () => ({
          review: {
            projectId: 'group/app',
            mrIid: 4,
            headSha: 'abc',
            promptVersion: 'review.v1',
            partitionVersion: 'single',
            verdict: 'risks',
            summary: 'one issue',
            createdAt: '2026-12-15T00:00:00.000Z',
            diff: 'DIFF-BODY-SECRET',
          },
          findings: [
            {
              projectId: 'group/app',
              mrIid: 4,
              headSha: 'abc',
              promptVersion: 'review.v1',
              partitionVersion: 'single',
              fingerprint: 'fp1',
              severity: 'major',
              category: 'bug',
              filePath: 'src/a.ts',
              message: 'null deref',
              lineStart: 10,
              lineEnd: null,
            },
          ],
        }),
      },
    }),
  );
  try {
    const result = await callText(client, 'get_review', {
      projectId: 'group/app',
      mrIid: 4,
      headSha: 'abc',
      promptVersion: 'review.v1',
      partitionVersion: 'single',
    });
    assert.equal(result.isError, false);
    assert.equal(result.text.includes('DIFF-BODY-SECRET'), false);
    assert.equal(JSON.parse(result.text).findings[0].lineEnd, null);
  } finally {
    await close();
  }
});

void test('write_policy validation failure does not call replace', async () => {
  const replaced: unknown[] = [];
  const { client, close } = await withClient(
    deps({
      editor: {
        writePolicy: () => {
          throw new Error('invalid strictness');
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
    const result = await callText(client, 'write_policy', { config: { defaults: {} } });
    assert.equal(result.isError, true);
    assert.equal(result.text.includes('invalid strictness'), true);
    assert.deepEqual(replaced, []);
  } finally {
    await close();
  }
});

void test('secrets_status never echoes a secret value', async () => {
  const { client, close } = await withClient(
    deps({
      secrets: () =>
        ({
          LLM_API_KEY: 'set',
          GITLAB_TOKEN: SECRET,
        }) as unknown as Record<string, 'set' | 'missing'>,
    }),
  );
  try {
    const result = await callText(client, 'secrets_status');
    assert.equal(result.isError, false);
    assert.equal(result.text.includes(SECRET), false);
    assert.deepEqual(JSON.parse(result.text), { LLM_API_KEY: 'set' });
  } finally {
    await close();
  }
});
