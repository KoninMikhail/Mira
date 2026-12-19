import assert from 'node:assert/strict';
import test from 'node:test';

import { McpToolCatalog } from './mcp-tool-catalog.ts';
import type { McpListedTool, McpSession } from './types.ts';

function session(tools: readonly McpListedTool[], calls: string[]): McpSession {
  return {
    listTools: () => Promise.resolve(tools),
    callTool: (name, args) => {
      calls.push(`${name}:${JSON.stringify(args)}`);
      return Promise.resolve(`ok:${name}`);
    },
    close: () => Promise.resolve(),
  };
}

const card: McpListedTool = {
  name: 'get_card',
  description: 'Read a card',
  inputSchema: { type: 'object', properties: { id: { type: 'string' } } },
};

void test('catalog routes calls and filters the allowlist', async () => {
  const calls: string[] = [];
  const catalog = await McpToolCatalog.open([
    {
      server: 'tasks',
      allow: ['get_card'],
      session: session([card, { name: 'create_card', inputSchema: { type: 'object' } }], calls),
    },
  ]);
  assert.deepEqual(
    catalog.list().map((tool) => tool.name),
    ['tasks__get_card'],
  );
  assert.equal(await catalog.call('tasks__get_card', { id: '7' }), 'ok:get_card');
  assert.deepEqual(calls, ['get_card:{"id":"7"}']);
});

void test('missing allowlisted tool fails at open', async () => {
  await assert.rejects(
    () =>
      McpToolCatalog.open([{ server: 'tasks', allow: ['missing'], session: session([card], []) }]),
    /has no tool missing/,
  );
});

void test('duplicate function names fail at open', async () => {
  await assert.rejects(
    () =>
      McpToolCatalog.open([
        { server: 'tasks', session: session([card], []) },
        { server: 'tasks', session: session([card], []) },
      ]),
    /Duplicate MCP tool name/,
  );
});

void test('close closes every session', async () => {
  let closed = 0;
  const one: McpSession = {
    listTools: () => Promise.resolve([]),
    callTool: () => Promise.resolve(''),
    close: () => {
      closed += 1;
      return Promise.resolve();
    },
  };
  const catalog = await McpToolCatalog.open([
    { server: 'a', session: one },
    { server: 'b', session: one },
  ]);
  await catalog.close();
  assert.equal(closed, 2);
});
