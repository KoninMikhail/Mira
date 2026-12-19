/** Resolve a raw harness tree into packs with extends and model rules. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  HARNESS_FILES,
  HarnessError,
  type HarnessFile,
  type RawHarness,
  type RawPack,
} from '../ports/index.ts';
import { buildHarnessCatalog } from './build-catalog.ts';
import { DEFAULT_REPO_RULES, DEFAULT_REVIEW_SETTINGS } from './constants.ts';

const ALL_FILES = Object.fromEntries(HARNESS_FILES.map((file) => [file, `${file} body`])) as Record<
  HarnessFile,
  string
>;

function raw(manifest: unknown, packs: Record<string, RawPack>): RawHarness {
  return { manifest, packs };
}

const base = (): RawPack => ({ config: undefined, files: { ...ALL_FILES } });

function message(fn: () => unknown): string {
  try {
    fn();
  } catch (error) {
    assert.ok(error instanceof HarnessError);
    return error.message;
  }
  assert.fail('expected a HarnessError');
}

function linkedPacks(last: number): Record<string, RawPack> {
  const packs: Record<string, RawPack> = {};
  for (let index = 0; index < last; index += 1)
    packs[`p${String(index)}`] = { config: { extends: `p${String(index + 1)}` }, files: {} };
  packs[`p${String(last)}`] = base();
  return packs;
}

test('buildHarnessCatalog resolves one default pack from built-in settings', () => {
  const catalog = buildHarnessCatalog(raw({ version: 1, default: 'default' }, { default: base() }));
  const pack = catalog.forModel('any');
  assert.equal(catalog.defaultPack, 'default');
  assert.equal(pack.name, 'default');
  assert.deepEqual(pack.review, DEFAULT_REVIEW_SETTINGS);
  assert.deepEqual(pack.repoRules, DEFAULT_REPO_RULES);
  assert.deepEqual(pack.files, ALL_FILES);
  assert.match(pack.revision, /^default@[0-9a-f]{8}$/);
});

test('forModel uses the first matching rule', () => {
  const catalog = buildHarnessCatalog(
    raw(
      {
        version: 1,
        default: 'default',
        models: [
          { match: 'gpt-4o-mini', pack: 'mini' },
          { match: 'gpt-*', pack: 'gpt' },
        ],
      },
      { default: base(), gpt: base(), mini: base() },
    ),
  );
  assert.equal(catalog.forModel('gpt-4o-mini').name, 'mini');
  assert.equal(catalog.forModel('gpt-4o').name, 'gpt');
  assert.equal(catalog.forModel('claude').name, 'default');
});

test('packs returns names sorted', () => {
  const catalog = buildHarnessCatalog(
    raw({ version: 1, default: 'default' }, { zeta: base(), default: base(), alpha: base() }),
  );
  assert.deepEqual(
    catalog.packs().map((pack) => pack.name),
    ['alpha', 'default', 'zeta'],
  );
});

test('settings inherit from the root of the extends chain down', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: { config: { review: { attempts: 3 } }, files: { ...ALL_FILES } },
        child: { config: { extends: 'default', review: { maxChunkTokens: 1000 } }, files: {} },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  assert.ok(child);
  assert.deepEqual(child.review, {
    maxChunkTokens: 1000,
    estimate: 'bytes',
    attempts: 3,
    mode: 'chunked',
  });
});

test('a grandchild keeps the nearer ancestor setting', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'a' },
      {
        a: { config: { repoRules: { maxBytes: 10 } }, files: { ...ALL_FILES } },
        b: { config: { extends: 'a', repoRules: { maxBytes: 20 } }, files: {} },
        c: { config: { extends: 'b' }, files: {} },
      },
    ),
  );
  const grandchild = catalog.packs().find((pack) => pack.name === 'c');
  assert.ok(grandchild);
  assert.equal(grandchild.repoRules.maxBytes, 20);
});

test('a file comes from the nearest pack that has it', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: base(),
        child: { config: { extends: 'default' }, files: { 'prompts/review.md': 'mine' } },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  assert.ok(child);
  assert.equal(child.files['prompts/review.md'], 'mine');
  assert.equal(child.files['system/review.md'], ALL_FILES['system/review.md']);
});

test('revisions differ when inherited files differ', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: base(),
        child: { config: { extends: 'default' }, files: { 'prompts/review.md': 'mine' } },
      },
    ),
  );
  const parent = catalog.forModel('any');
  const child = catalog.packs().find((pack) => pack.name === 'child');
  assert.ok(child);
  assert.notEqual(parent.revision, child.revision);
});

test('an unused pack is still validated', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default' },
          { default: base(), broken: { config: undefined, files: {} } },
        ),
      ),
    ),
    'harness: pack "broken": missing system/review.md (not in the pack or its parents)',
  );
});

test('an empty file is rejected', () => {
  const files = { ...ALL_FILES, 'prompts/review.md': '  \n' };
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw({ version: 1, default: 'default' }, { default: { config: undefined, files } }),
      ),
    ),
    'harness: pack "default": prompts/review.md is empty',
  );
});

test('a pack name must match the pack name pattern', () => {
  assert.equal(
    message(() => buildHarnessCatalog(raw({ version: 1, default: 'Bad' }, { Bad: base() }))),
    'harness: pack "Bad": name must match ^[a-z0-9][a-z0-9._-]{0,62}$',
  );
});

test('the default pack must exist', () => {
  assert.equal(
    message(() => buildHarnessCatalog(raw({ version: 1, default: 'main' }, { default: base() }))),
    'harness: harness.yml: default pack "main" does not exist',
  );
});

test('a model rule must point at an existing pack', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default', models: [{ match: '*', pack: 'nope' }] },
          { default: base() },
        ),
      ),
    ),
    'harness: harness.yml: models[0] points to missing pack "nope"',
  );
});

test('extends must name an existing pack', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default' },
          { default: base(), child: { config: { extends: 'ghost' }, files: {} } },
        ),
      ),
    ),
    'harness: pack "child": extends missing pack "ghost"',
  );
});

test('an extends cycle names the chain', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'a' },
          {
            a: { config: { extends: 'b' }, files: {} },
            b: { config: { extends: 'a' }, files: {} },
          },
        ),
      ),
    ),
    'harness: pack "a": extends cycle a -> b -> a',
  );
});

test('a pack cannot extend itself', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default' },
          { default: { config: { extends: 'default' }, files: {} } },
        ),
      ),
    ),
    'harness: pack "default": extends cycle default -> default',
  );
});

test('params merge along extends and a null value removes a key', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: { config: { params: { a: 1, b: 2 } }, files: { ...ALL_FILES } },
        child: { config: { extends: 'default', params: { b: 3, c: null } }, files: {} },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  assert.ok(child);
  assert.deepEqual(child.params, { a: 1, b: 3 });
});

test('engines come from the nearest pack that sets them', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: { config: { engines: ['openai'] }, files: { ...ALL_FILES } },
        child: { config: { extends: 'default' }, files: {} },
        grand: { config: { extends: 'child', engines: ['cli'] }, files: {} },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  const grand = catalog.packs().find((pack) => pack.name === 'grand');
  assert.ok(child);
  assert.ok(grand);
  assert.deepEqual(child.engines, ['openai']);
  assert.deepEqual(grand.engines, ['cli']);
});

test('homeDir comes from the nearest pack that has a home directory', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'base' },
      {
        base: { ...base(), home: { dir: '/h/base', digest: 'd1' } },
        child: { config: { extends: 'base' }, files: {} },
        own: {
          config: { extends: 'base' },
          files: {},
          home: { dir: '/h/child', digest: 'd2' },
        },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  const own = catalog.packs().find((pack) => pack.name === 'own');
  assert.ok(child);
  assert.ok(own);
  assert.equal(child.homeDir, '/h/base');
  assert.equal(own.homeDir, '/h/child');
});

test('a pack without home in its chain omits homeDir', () => {
  const catalog = buildHarnessCatalog(raw({ version: 1, default: 'default' }, { default: base() }));
  const pack = catalog.forModel('any');
  assert.equal(Object.hasOwn(pack, 'homeDir'), false);
});

test('a pack without engines omits the field and has empty params', () => {
  const catalog = buildHarnessCatalog(raw({ version: 1, default: 'default' }, { default: base() }));
  const pack = catalog.forModel('any');
  assert.equal(Object.hasOwn(pack, 'engines'), false);
  assert.deepEqual(pack.params, {});
});

test('routed returns the default pack and packs named by models', () => {
  const catalog = buildHarnessCatalog(
    raw(
      {
        version: 1,
        default: 'default',
        models: [
          { match: 'a*', pack: 'gpt' },
          { match: 'b*', pack: 'gpt' },
        ],
      },
      { default: base(), gpt: base(), base: base() },
    ),
  );
  assert.deepEqual(
    catalog.routed().map((pack) => pack.name),
    ['default', 'gpt'],
  );
});

test('a pack without agent files stays chunked and omits the agent prompt', () => {
  const catalog = buildHarnessCatalog(raw({ version: 1, default: 'default' }, { default: base() }));
  const pack = catalog.forModel('any');
  assert.equal(pack.review.mode, 'chunked');
  assert.equal(Object.hasOwn(pack.files, 'prompts/review-agent.md'), false);
});

test('mcp comes from the nearest pack that sets it', () => {
  const serverA = {
    name: 'tasks',
    transport: 'stdio',
    command: 'npx',
    args: ['-y', 'task-mcp'],
    env: { TASK_TOKEN: '${MIRA_MCP_TASK_TOKEN}' },
  };
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: { config: { mcp: [serverA] }, files: { ...ALL_FILES } },
        child: { config: { extends: 'default' }, files: {} },
        child2: { config: { extends: 'default', mcp: [] }, files: {} },
        plain: base(),
      },
    ),
  );
  const mcpOf = (name: string): unknown => catalog.packs().find((pack) => pack.name === name)?.mcp;
  assert.deepEqual(mcpOf('child'), [serverA]);
  assert.deepEqual(mcpOf('child2'), []);
  assert.deepEqual(mcpOf('plain'), []);
});

test('agent files and review.mode inherit along extends', () => {
  const catalog = buildHarnessCatalog(
    raw(
      { version: 1, default: 'default' },
      {
        default: {
          config: undefined,
          files: {
            ...ALL_FILES,
            'system/review-agent.md': 'agent system',
            'prompts/review-agent.md': 'agent prompt',
          },
        },
        child: { config: { extends: 'default', review: { mode: 'agent' } }, files: {} },
      },
    ),
  );
  const child = catalog.packs().find((pack) => pack.name === 'child');
  assert.ok(child);
  assert.equal(child.files['system/review-agent.md'], 'agent system');
  assert.equal(child.review.mode, 'agent');
});

test('agent mode requires both agent files after inheritance', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default' },
          {
            default: {
              config: { review: { mode: 'agent' } },
              files: { ...ALL_FILES, 'system/review-agent.md': 'agent system' },
            },
          },
        ),
      ),
    ),
    'harness: pack "default": review.mode agent needs system/review-agent.md and prompts/review-agent.md',
  );
});

test('an empty optional agent file is rejected', () => {
  assert.equal(
    message(() =>
      buildHarnessCatalog(
        raw(
          { version: 1, default: 'default' },
          {
            default: {
              config: undefined,
              files: { ...ALL_FILES, 'prompts/review-agent.md': ' \n' },
            },
          },
        ),
      ),
    ),
    'harness: pack "default": prompts/review-agent.md is empty',
  );
});

test('an extends chain deeper than 8 is rejected and 8 hops still build', () => {
  assert.equal(
    message(() => buildHarnessCatalog(raw({ version: 1, default: 'p9' }, linkedPacks(9)))),
    'harness: pack "p0": extends chain is deeper than 8',
  );
  const catalog = buildHarnessCatalog(raw({ version: 1, default: 'p8' }, linkedPacks(8)));
  assert.equal(catalog.defaultPack, 'p8');
  assert.equal(catalog.packs().length, 9);
});
