import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

test('asks for names on filesystem checks and conditions with multiple calls', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'mira-oxlint-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  const fixture = join(cwd, 'fixture.ts');
  await writeFile(
    fixture,
    `import fs, { existsSync as pathExists } from 'node:fs';

export function direct(path: string) {
  if (pathExists(path)) return 1;
  if (!fs.existsSync(path)) return 2;
  const exists = fs.existsSync(path);
  if (exists) return 3;
  return 4;
}

export function shadowed(pathExists: (path: string) => boolean, path: string) {
  if (pathExists(path)) return 1;
  return 2;
}

export function multiple(path: string, paths: string[], ready: () => boolean) {
  if (path.trim().endsWith('.md')) return 1;
  if (path.startsWith('/') && ready()) return 2;
  if (ready() && ready()) return 3;
  if (path.startsWith('/')) return 4;
  if (paths.some((entry) => entry.trim().endsWith(path))) return 5;
  return 6;
}
`,
  );
  const root = new URL('../../', import.meta.url);
  const result = spawnSync(
    process.execPath,
    [
      fileURLToPath(new URL('node_modules/oxlint/bin/oxlint', root)),
      '--config',
      fileURLToPath(new URL('.oxlintrc.json', root)),
      '--format',
      'json',
      fixture,
    ],
    { cwd, encoding: 'utf8' },
  );
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const { diagnostics } = JSON.parse(result.stdout);
  assert.deepEqual(diagnostics.map(({ code, severity }) => `${code}:${severity}`).sort(), [
    'mira(hoist-exists-sync):warning',
    'mira(hoist-exists-sync):warning',
    'mira(hoist-if-calls):warning',
    'mira(hoist-if-calls):warning',
    'mira(hoist-if-calls):warning',
  ]);
  assert.ok(diagnostics.some(({ message }) => message.includes('including 2 method calls')));
});

test('forbids model SDKs, child_process, and worker adapters in core', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'mira-oxlint-boundary-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  const coreFile = join(cwd, 'src', 'core', 'boundary.ts');
  const workerFile = join(cwd, 'src', 'worker', 'boundary.ts');
  await mkdir(join(cwd, 'src', 'core'), { recursive: true });
  await mkdir(join(cwd, 'src', 'worker'), { recursive: true });
  await writeFile(
    coreFile,
    `import { spawn } from 'node:child_process';
import { exec } from 'child_process';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { Agent } from '@cursor/sdk';
import { createOpencode } from '@opencode/sdk';
import { run } from '../adapters/llm/client.ts';

export const markers = [spawn, exec, OpenAI, Anthropic, Agent, createOpencode, run];
`,
  );
  await writeFile(
    workerFile,
    `import { spawn } from 'node:child_process';
import OpenAI from 'openai';
import Anthropic from '@anthropic-ai/sdk';
import { Agent } from '@cursor/sdk';
import { createOpencode } from '@opencode/sdk';

export const markers = [spawn, OpenAI, Anthropic, Agent, createOpencode];
`,
  );

  const root = new URL('../../', import.meta.url);
  const lint = (fixture) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('node_modules/oxlint/bin/oxlint', root)),
        '--config',
        fileURLToPath(new URL('.oxlintrc.json', root)),
        '--format',
        'json',
        fixture,
      ],
      { cwd, encoding: 'utf8' },
    );

  const core = lint(coreFile);
  const coreDiagnostics = JSON.parse(core.stdout).diagnostics.filter(
    (item) => item.code === 'mira(layer-boundaries)',
  );
  for (const specifier of [
    'node:child_process',
    'child_process',
    'openai',
    '@anthropic-ai/sdk',
    '@cursor/sdk',
    '@opencode/sdk',
    '../adapters/llm/client.ts',
  ])
    assert.ok(
      coreDiagnostics.some(({ message }) => message.includes(specifier)),
      `core import ${specifier} was not reported: ${core.stdout}`,
    );

  const worker = lint(workerFile);
  assert.equal(worker.status, 0, worker.stdout + worker.stderr);
  const workerDiagnostics = JSON.parse(worker.stdout).diagnostics.filter(
    (item) => item.code === 'mira(layer-boundaries)',
  );
  assert.deepEqual(workerDiagnostics, []);
});

test('forbids core from importing adapters and allows the worker entrypoint', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'mira-oxlint-adapter-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  const coreFile = join(cwd, 'src', 'core', 'nested', 'boundary.ts');
  const workerEntry = join(cwd, 'src', 'entrypoints', 'worker', 'boundary.ts');
  await mkdir(join(cwd, 'src', 'core', 'nested'), { recursive: true });
  await mkdir(join(cwd, 'src', 'entrypoints', 'worker'), { recursive: true });
  await writeFile(
    coreFile,
    `import { publish } from '../../adapters/publisher/gitlab/index.ts';
import { connect } from '../../adapters/tools/mcp/client.ts';

export const markers = [publish, connect];
`,
  );
  await writeFile(
    workerEntry,
    `import { publish } from '../../adapters/publisher/gitlab/index.ts';
import { connect } from '../../adapters/tools/mcp/client.ts';

export const markers = [publish, connect];
`,
  );

  const root = new URL('../../', import.meta.url);
  const lint = (fixture) =>
    spawnSync(
      process.execPath,
      [
        fileURLToPath(new URL('node_modules/oxlint/bin/oxlint', root)),
        '--config',
        fileURLToPath(new URL('.oxlintrc.json', root)),
        '--format',
        'json',
        fixture,
      ],
      { cwd, encoding: 'utf8' },
    );

  const core = lint(coreFile);
  const coreDiagnostics = JSON.parse(core.stdout).diagnostics.filter(
    (item) => item.code === 'mira(layer-boundaries)',
  );
  for (const specifier of [
    '../../adapters/publisher/gitlab/index.ts',
    '../../adapters/tools/mcp/client.ts',
  ])
    assert.ok(
      coreDiagnostics.some(({ message }) => message.includes(specifier)),
      `core import ${specifier} was not reported: ${core.stdout}`,
    );

  const worker = lint(workerEntry);
  assert.equal(worker.status, 0, worker.stdout + worker.stderr);
  const workerDiagnostics = JSON.parse(worker.stdout).diagnostics.filter(
    (item) => item.code === 'mira(layer-boundaries)',
  );
  assert.deepEqual(workerDiagnostics, []);
});
