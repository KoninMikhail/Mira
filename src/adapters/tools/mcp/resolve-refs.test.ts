/** ${MIRA_MCP_*} references in MCP env and headers become lookup values. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { McpHttpServerSpec, McpStdioServerSpec } from '../../../worker/ports/harness.ts';
import { resolveMcpRefs } from './resolve-refs.ts';

const VALUES: Readonly<Record<string, string>> = { MIRA_MCP_A: '1', MIRA_MCP_B: '2' };

function lookup(name: string): string {
  const value = VALUES[name];
  if (value === undefined)
    throw new Error(`missing ${name}`);
  return value;
}

test('resolveMcpRefs replaces env references and leaves the input unchanged', () => {
  const server: McpStdioServerSpec = {
    name: 'tasks',
    transport: 'stdio',
    command: 'npx',
    args: [],
    env: { T: '${MIRA_MCP_A}', U: 'plain', V: 'x-${MIRA_MCP_A}-${MIRA_MCP_B}' },
  };
  const resolved = resolveMcpRefs(server, lookup);
  assert.equal(resolved.transport, 'stdio');
  if (resolved.transport !== 'stdio')
    return;
  assert.deepEqual(resolved.env, { T: '1', U: 'plain', V: 'x-1-2' });
  assert.deepEqual(server.env, {
    T: '${MIRA_MCP_A}',
    U: 'plain',
    V: 'x-${MIRA_MCP_A}-${MIRA_MCP_B}',
  });
});

test('resolveMcpRefs replaces header references and keeps the url', () => {
  const server: McpHttpServerSpec = {
    name: 'docs',
    transport: 'http',
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer ${MIRA_MCP_A}' },
  };
  const resolved = resolveMcpRefs(server, lookup);
  assert.equal(resolved.transport, 'http');
  if (resolved.transport !== 'http')
    return;
  assert.equal(resolved.headers['Authorization'], 'Bearer 1');
  assert.equal(resolved.url, server.url);
});

test('resolveMcpRefs propagates a lookup error', () => {
  const server: McpStdioServerSpec = {
    name: 'tasks',
    transport: 'stdio',
    command: 'npx',
    args: [],
    env: { T: '${MIRA_MCP_A}' },
  };
  const failing = (): string => {
    throw new Error('MIRA_MCP_A or MIRA_MCP_A_FILE is required');
  };
  assert.throws(() => resolveMcpRefs(server, failing), /MIRA_MCP_A or MIRA_MCP_A_FILE is required/);
});
