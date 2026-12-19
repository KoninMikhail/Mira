/** The CLI example harness stays loadable and valid for the cli engine. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { readHarnessTree } from '../../adapters/harness/fs/index.ts';
import { createCliRunner } from '../../adapters/llm/cli/index.ts';
import { assertHarnessFitsEngine, buildHarnessCatalog } from '../../worker/harness/index.ts';

const EXAMPLE_DIR = path.resolve('examples', 'cli-claude-code', 'harness');

test('the Claude Code example harness fits the cli engine', async () => {
  const catalog = buildHarnessCatalog(await readHarnessTree(EXAMPLE_DIR));
  assert.equal(catalog.defaultPack, 'claude-code');
  const pack = catalog.forModel('claude-sonnet-4-5');
  assert.deepEqual(pack.engines, ['cli']);
  assert.equal(pack.review.mode, 'agent');
  assert.ok(pack.homeDir?.endsWith(path.join('claude-code', 'home')));
  const runner = createCliRunner({
    apiKey: { read: () => 'k' },
    scratchRoot: 'unused',
    hostEnv: {},
  });
  assert.doesNotThrow(() => assertHarnessFitsEngine(catalog, runner));
});
