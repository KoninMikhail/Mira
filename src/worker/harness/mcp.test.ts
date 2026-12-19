/** Parse the pack.yml mcp list. Values are checked, not resolved. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HarnessError } from '../ports/index.ts';
import { parseMcpServers } from './mcp.ts';

const WHERE = 'pack "p"';

function message(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof HarnessError);
    return error.message;
  }
  assert.fail('expected a HarnessError');
}

function failure(text: string): string {
  return `harness: ${WHERE}: ${text}`;
}

test('parseMcpServers keeps a stdio server', () => {
  const server = {
    name: 'tasks',
    transport: 'stdio' as const,
    command: 'npx',
    args: ['-y', 'task-mcp'],
    env: { TASK_TOKEN: '${MIRA_MCP_TASK_TOKEN}' },
    tools: ['get_card'],
  };
  assert.deepEqual(parseMcpServers(WHERE, [server]), [server]);
});

test('parseMcpServers defaults stdio args and env and omits tools', () => {
  assert.deepEqual(
    parseMcpServers(WHERE, [{ name: 'tasks', transport: 'stdio', command: 'npx' }]),
    [{ name: 'tasks', transport: 'stdio', command: 'npx', args: [], env: {} }],
  );
});

test('parseMcpServers keeps an http server', () => {
  const server = {
    name: 'docs',
    transport: 'http' as const,
    url: 'https://example.com/mcp',
    headers: { Authorization: 'Bearer ${MIRA_MCP_DOCS}' },
  };
  assert.deepEqual(parseMcpServers(WHERE, [server]), [server]);
});

test('parseMcpServers defaults http headers', () => {
  assert.deepEqual(
    parseMcpServers(WHERE, [{ name: 'docs', transport: 'http', url: 'https://example.com/mcp' }]),
    [{ name: 'docs', transport: 'http', url: 'https://example.com/mcp', headers: {} }],
  );
});

test('parseMcpServers accepts an empty list', () => {
  assert.deepEqual(parseMcpServers(WHERE, []), []);
});

test('parseMcpServers rejects a value that is not a list', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, 'x')),
    failure('mcp must be a list'),
  );
});

test('parseMcpServers rejects an item that is not a mapping', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, [1])),
    failure('mcp[0] must be a mapping'),
  );
});

test('parseMcpServers rejects a server name that does not match the pattern', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, [{ name: '1x', transport: 'stdio', command: 'a' }])),
    failure('mcp[0].name must be a letter followed by up to 31 letters, digits, "_" or "-"'),
  );
});

test('parseMcpServers rejects a transport other than stdio or http', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, [{ name: 'a', transport: 'ws' }])),
    failure('mcp[0].transport must be stdio or http'),
  );
});

test('parseMcpServers rejects a key the transport does not allow', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [{ name: 'a', transport: 'stdio', command: 'a', url: 'https://x' }]),
    ),
    failure('mcp[0]: unknown key "url"'),
  );
});

test('parseMcpServers rejects an empty command', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, [{ name: 'a', transport: 'stdio', command: '' }])),
    failure('mcp[0].command must be a non-empty string'),
  );
});

test('parseMcpServers rejects args that are not a list of strings', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [{ name: 'a', transport: 'stdio', command: 'a', args: [1] }]),
    ),
    failure('mcp[0].args must be a list of strings'),
  );
});

test('parseMcpServers rejects an env map whose names are not variables', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [
        { name: 'a', transport: 'stdio', command: 'a', env: { 'A-B': 'x' } },
      ]),
    ),
    failure('mcp[0].env must map variable names to strings'),
  );
});

test('parseMcpServers rejects a url that is not http(s)', () => {
  assert.equal(
    message(() => parseMcpServers(WHERE, [{ name: 'a', transport: 'http', url: 'ftp://x' }])),
    failure('mcp[0].url must be an http(s) URL'),
  );
});

test('parseMcpServers rejects an empty header name', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [
        { name: 'a', transport: 'http', url: 'https://example.com', headers: { '': 'x' } },
      ]),
    ),
    failure('mcp[0].headers must map names to strings'),
  );
});

test('parseMcpServers rejects an empty tools list', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [{ name: 'a', transport: 'stdio', command: 'a', tools: [] }]),
    ),
    failure('mcp[0].tools must be a non-empty list of tool names'),
  );
});

test('parseMcpServers rejects an env reference that is not MIRA_MCP_*', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [
        { name: 'a', transport: 'stdio', command: 'a', env: { T: '${HOME}' } },
      ]),
    ),
    failure('mcp[0].env.T: "${HOME}" is not allowed; use ${MIRA_MCP_<NAME>}'),
  );
});

test('parseMcpServers rejects a lower-case header reference', () => {
  assert.equal(
    message(() =>
      parseMcpServers(WHERE, [
        {
          name: 'a',
          transport: 'http',
          url: 'https://example.com',
          headers: { A: 'x ${MIRA_MCP_ok}' },
        },
      ]),
    ),
    failure('mcp[0].headers.A: "${MIRA_MCP_ok}" is not allowed; use ${MIRA_MCP_<NAME>}'),
  );
});

test('parseMcpServers rejects two servers with the same name', () => {
  const server = { name: 'a', transport: 'stdio' as const, command: 'a' };
  assert.equal(
    message(() => parseMcpServers(WHERE, [server, { ...server }])),
    failure('mcp: duplicate server name "a"'),
  );
});
