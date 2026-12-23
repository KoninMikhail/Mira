/** The CLI example and published CLI-worker harnesses stay valid for the cli engine. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { readHarnessTree } from '../../adapters/harness/fs/index.ts';
import { createCliRunner } from '../../adapters/llm/cli/index.ts';
import { assertHarnessFitsEngine, buildHarnessCatalog } from '../../worker/harness/index.ts';

const EXAMPLE_DIR = path.resolve('examples', 'cli-claude-code', 'harness');

const CLI_WORKERS = [
  {
    dir: path.resolve('deploy', 'cli-workers', 'opencode', 'harness'),
    pack: 'opencode',
    model: 'opencode/deepseek-v4.1-flash-free',
    command: 'opencode',
  },
  {
    dir: path.resolve('deploy', 'cli-workers', 'claude', 'harness'),
    pack: 'claude-code',
    model: 'claude-sonnet-4-5',
    command: 'claude',
  },
  {
    dir: path.resolve('deploy', 'cli-workers', 'cursor', 'harness'),
    pack: 'cursor',
    model: 'grok-4.7',
    command: 'cursor-agent',
  },
  {
    dir: path.resolve('deploy', 'cli-workers', 'codex', 'harness'),
    pack: 'codex',
    model: 'gpt-5.5',
    command: 'codex',
  },
] as const;

function cliRunner() {
  return createCliRunner({
    apiKey: { read: () => 'k' },
    scratchRoot: 'unused',
    hostEnv: {},
  });
}

test('CLI packs ship the same description and review templates as the built-in pack', async () => {
  const builtin = buildHarnessCatalog(await readHarnessTree(path.resolve('harness'))).forModel(
    'any-model',
  );
  for (const dir of [EXAMPLE_DIR, ...CLI_WORKERS.map((worker) => worker.dir)]) {
    const pack = buildHarnessCatalog(await readHarnessTree(dir)).forModel('any-model');
    for (const file of [
      'prompts/assistant.md',
      'prompts/review.md',
      'prompts/review-agent.md',
    ] as const)
      assert.equal(pack.files[file], builtin.files[file], `${dir}: ${file}`);
  }
});

test('the Claude Code example harness fits the cli engine', async () => {
  const catalog = buildHarnessCatalog(await readHarnessTree(EXAMPLE_DIR));
  assert.equal(catalog.defaultPack, 'claude-code');
  const pack = catalog.forModel('claude-sonnet-4-5');
  assert.deepEqual(pack.engines, ['cli']);
  assert.equal(pack.review.mode, 'agent');
  assert.ok(pack.homeDir?.endsWith(path.join('claude-code', 'home')));
  assert.doesNotThrow(() => assertHarnessFitsEngine(catalog, cliRunner()));
});

for (const worker of CLI_WORKERS)
  test(`the ${worker.pack} CLI worker harness fits the cli engine`, async () => {
    const catalog = buildHarnessCatalog(await readHarnessTree(worker.dir));
    assert.equal(catalog.defaultPack, worker.pack);
    const pack = catalog.forModel(worker.model);
    assert.deepEqual(pack.engines, ['cli']);
    assert.equal(pack.review.mode, 'agent');
    const command = pack.params['command'];
    assert.ok(Array.isArray(command));
    assert.equal(command[0], worker.command);
    assert.doesNotThrow(() => assertHarnessFitsEngine(catalog, cliRunner()));
  });
