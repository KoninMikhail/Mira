/** Startup and per-command checks that a pack fits the worker engine. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { HARNESS_FILES, HarnessError, type HarnessFile, type RawHarness } from '../ports/index.ts';
import { FakeHarnessCatalog, testHarnessPack } from '../testing/fakes.ts';
import { assertHarnessFitsEngine } from './assert-harness-fits-engine.ts';
import { buildHarnessCatalog } from './build-catalog.ts';

const ALL_FILES = Object.fromEntries(HARNESS_FILES.map((file) => [file, `${file} body`])) as Record<
  HarnessFile,
  string
>;

const CAPS = { workspace: true, tools: true } as const;

function message(fn: () => void): string {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof HarnessError);
    return error.message;
  }
  assert.fail('expected a HarnessError');
}

test('the default pack must support the worker engine', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ engines: ['anthropic'] }));
  assert.equal(
    message(() => {
      assertHarnessFitsEngine(catalog, { name: 'openai', capabilities: CAPS });
    }),
    'harness: default pack "test" does not support engine "openai"',
  );
});

test('params on a routed pack are rejected when the engine takes none', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ params: { a: 1 } }));
  assert.equal(
    message(() => {
      assertHarnessFitsEngine(catalog, { name: 'cursor', capabilities: CAPS });
    }),
    'harness: pack "test": params are set, but engine "cursor" takes none',
  );
});

test('validateParams problems are reported for a routed pack', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ params: { a: 1 } }));
  assert.equal(
    message(() => {
      assertHarnessFitsEngine(catalog, {
        name: 'openai',
        capabilities: CAPS,
        validateParams: () => '"model" is set by the worker',
      });
    }),
    'harness: pack "test": params: "model" is set by the worker',
  );
});

test('validateParams returning undefined accepts the pack', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ params: { a: 1 } }));
  const problem: string | undefined = undefined;
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, {
      name: 'openai',
      capabilities: CAPS,
      validateParams: () => problem,
    });
  });
});

test('a routed pack for another engine skips params the engine would reject', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack(), {
    cli: testHarnessPack({ name: 'cli', engines: ['cli'], params: { a: 1 } }),
  });
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, {
      name: 'openai',
      capabilities: CAPS,
      validateParams: (params) => (Object.keys(params).length > 0
        ? 'rejected'
        : undefined),
    });
  });
});

test('a pack used only through extends and not routed is not checked', () => {
  const raw: RawHarness = {
    manifest: { version: 1, default: 'default' },
    packs: {
      default: { config: undefined, files: { ...ALL_FILES } },
      base: { config: { params: { a: 1 } }, files: { ...ALL_FILES } },
    },
  };
  const catalog = buildHarnessCatalog(raw);
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, { name: 'cursor', capabilities: CAPS });
  });
});

test('agent mode requires an engine with workspace access', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ review: { mode: 'agent' } }));
  assert.equal(
    message(() => {
      assertHarnessFitsEngine(catalog, {
        name: 'openai',
        capabilities: { workspace: false, tools: true },
      });
    }),
    'harness: pack "test": review.mode agent needs an engine with workspace access; engine "openai" has none',
  );
});

test('agent mode allows an engine that has workspace access and no tools', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ review: { mode: 'agent' } }));
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, {
      name: 'cli',
      capabilities: { workspace: true, tools: false },
    });
  });
});

const SERVER_A = {
  name: 'tasks',
  transport: 'stdio' as const,
  command: 'npx',
  args: [] as const,
  env: {},
};

test('mcp servers require an engine that runs worker tools', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ mcp: [SERVER_A] }));
  assert.equal(
    message(() => {
      assertHarnessFitsEngine(catalog, {
        name: 'cursor',
        capabilities: { workspace: true, tools: false },
      });
    }),
    'harness: pack "test": mcp servers are set, but engine "cursor" runs its own tools; configure them in the pack home/ instead',
  );
});

test('mcp servers are allowed when the engine runs worker tools', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack({ mcp: [SERVER_A] }));
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, {
      name: 'cursor',
      capabilities: { workspace: true, tools: true },
    });
  });
});

test('an agent pack for another engine is not checked', () => {
  const catalog = new FakeHarnessCatalog(testHarnessPack(), {
    agentic: testHarnessPack({ name: 'agentic', engines: ['cli'], review: { mode: 'agent' } }),
  });
  assert.doesNotThrow(() => {
    assertHarnessFitsEngine(catalog, {
      name: 'openai',
      capabilities: { workspace: false, tools: true },
    });
  });
});
