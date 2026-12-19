/** Open each routed pack's MCP servers once and close them together. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { McpServerSpec } from '../../worker/ports/harness.ts';
import { HarnessError } from '../../worker/ports/harness.ts';
import type { WorkerToolCatalog } from '../../worker/ports/tools.ts';
import {
  createRecordingLogger,
  FakeHarnessCatalog,
  testHarnessPack,
} from '../../worker/testing/fakes.ts';
import { openPackTools, type PackToolsDeps } from './pack-tools.ts';

function stdio(name: string, env: Readonly<Record<string, string>> = {}): McpServerSpec {
  return { name, transport: 'stdio', command: 'npx', args: [], env };
}

function catalogFor(
  connect: PackToolsDeps['connect'],
  lookup: PackToolsDeps['lookup'] = () => '1',
): { deps: PackToolsDeps; logger: ReturnType<typeof createRecordingLogger>; closed: string[] } {
  const closed: string[] = [];
  const logger = createRecordingLogger();
  const recording: PackToolsDeps['connect'] = async (servers) => {
    const tools = await connect(servers);
    return {
      list: () => tools.list(),
      call: (name, args) => tools.call(name, args),
      close: async () => {
        closed.push(servers[0]?.name ?? '');
        await tools.close();
      },
    };
  };
  return { deps: { lookup, connect: recording, logger }, logger, closed };
}

function listed(): WorkerToolCatalog & { close(): Promise<void> } {
  return {
    list: () => [{ name: 'srv__t', description: '', inputSchema: {} }],
    call: () => Promise.resolve(''),
    close: () => Promise.resolve(),
  };
}

test('openPackTools connects only packs that have mcp and support the engine', async () => {
  const seen: McpServerSpec[][] = [];
  const { deps, logger } = catalogFor(async (servers) => {
    seen.push([...servers]);
    return listed();
  });
  const catalog = new FakeHarnessCatalog(testHarnessPack({ name: 'b' }), {
    a: testHarnessPack({
      name: 'a',
      mcp: [stdio('tasks', { T: '${MIRA_MCP_A}' })],
    }),
  });
  const opened = await openPackTools(catalog, 'fake', deps);
  assert.equal(opened.byPack.has('a'), true);
  assert.equal(opened.byPack.has('b'), false);
  const first = seen[0]?.[0];
  assert.ok(first);
  assert.equal(first.transport, 'stdio');
  if (first.transport === 'stdio')
    assert.deepEqual(first.env, { T: '1' });
  const logs = logger.entries.filter((entry) => entry.message === 'mcp.tools');
  assert.equal(logs.length, 1);
  assert.equal(logs[0]?.level, 'info');
  assert.deepEqual(logs[0]?.fields, { pack: 'a', count: 1, tools: ['srv__t'] });
});

test('openPackTools skips a pack that does not support the engine', async () => {
  let calls = 0;
  const { deps } = catalogFor(async () => {
    calls += 1;
    return listed();
  });
  const catalog = new FakeHarnessCatalog(
    testHarnessPack({
      name: 'cli-pack',
      engines: ['cli'],
      mcp: [stdio('tasks', { T: '${MIRA_MCP_A}' })],
    }),
  );
  const opened = await openPackTools(catalog, 'fake', deps);
  assert.equal(calls, 0);
  assert.equal(opened.byPack.has('cli-pack'), false);
});

test('openPackTools wraps a lookup error with the pack and server name', async () => {
  const { deps } = catalogFor(
    async () => listed(),
    () => {
      throw new Error('MIRA_MCP_A or MIRA_MCP_A_FILE is required');
    },
  );
  const catalog = new FakeHarnessCatalog(
    testHarnessPack({ name: 'a', mcp: [stdio('tasks', { T: '${MIRA_MCP_A}' })] }),
  );
  await assert.rejects(
    () => openPackTools(catalog, 'fake', deps),
    (error: unknown) => {
      assert.ok(error instanceof HarnessError);
      assert.equal(
        error.message,
        'harness: pack "a": mcp server "tasks": MIRA_MCP_A or MIRA_MCP_A_FILE is required',
      );
      return true;
    },
  );
});

test('openPackTools closes catalogs opened before a later connect fails', async () => {
  let calls = 0;
  const { deps, closed } = catalogFor(async () => {
    calls += 1;
    if (calls === 2)
      throw new Error('boom');
    return listed();
  });
  const catalog = new FakeHarnessCatalog(testHarnessPack({ name: 'a', mcp: [stdio('one')] }), {
    b: testHarnessPack({ name: 'b', mcp: [stdio('two')] }),
  });
  await assert.rejects(() => openPackTools(catalog, 'fake', deps), /boom/);
  assert.deepEqual(closed, ['one']);
});

test('PackTools.close closes every opened catalog', async () => {
  const { deps, closed } = catalogFor(async () => listed());
  const catalog = new FakeHarnessCatalog(testHarnessPack({ name: 'a', mcp: [stdio('one')] }), {
    b: testHarnessPack({ name: 'b', mcp: [stdio('two')] }),
  });
  const opened = await openPackTools(catalog, 'fake', deps);
  await opened.close();
  assert.deepEqual(closed, ['one', 'two']);
});
