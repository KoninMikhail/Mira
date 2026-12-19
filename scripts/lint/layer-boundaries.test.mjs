import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

const fixtures = {
  'src/contracts/worker/a.ts': `import type { X } from '../../core/domain/index.ts';
import { Buffer } from 'node:buffer';
import YAML from 'yaml';
import type { Y } from './commands.ts';
`,
  'src/core/b.ts': `import { run } from '../worker/runtime/index.ts';
import type { WorkerCommand } from '../contracts/worker/index.ts';
export { z } from '../worker/z.ts';
export const lazy = () => import('../worker/x.ts');
import { readFile } from 'node:fs/promises';
`,
  'src/worker/runtime/c.ts': `import type { Clock } from '../../core/ports/index.ts';
import { createOpenAiRunner } from '../../adapters/llm/openai/index.ts';
import { createLogger } from '../../observability/logger.ts';
import { loadWorkerConfig } from '../../config/worker.ts';
import type { LlmRunner } from '../ports/index.ts';
import type { WorkerCommand } from '../../contracts/worker/index.ts';
import { setTimeout } from 'node:timers/promises';
`,
  'src/adapters/llm/openai/d.ts': `import type { ReviewEngine } from '../../../core/ports/index.ts';
import { executeCommand } from '../../../worker/runtime/index.ts';
import type { LlmRunner } from '../../../worker/ports/index.ts';
import { McpToolCatalog } from '../../tools/mcp/index.ts';
import OpenAI from 'openai';
`,
  'src/adapters/vcs/gitlab/e.ts': `import { executeCommand } from '../../../worker/runtime/index.ts';
import type { VcsReader } from '../../../core/ports/index.ts';
import type { CommandSource } from '../../../worker/ports/index.ts';
`,
  'src/entrypoints/worker/f.ts': `import type { Clock } from '../../core/ports/index.ts';
import { runWorkerLoop } from '../../worker/runtime/index.ts';
import { loadWorkerConfig } from '../../config/worker.ts';
import { createLogger } from '../../observability/logger.ts';
`,
  'src/config/worker.ts': `import type { ProjectPolicy } from '../core/policy/types.ts';
import { ROUTE_NAME_PATTERN } from '../contracts/worker/index.ts';
import type { SecretSource } from '../worker/ports/index.ts';
`,
  'src/config/index.ts': `import type { ProjectPolicy } from '../core/policy/types.ts';
`,
  'src/entrypoints/main.ts': `import { x } from '../core/index.ts';
import { y } from '../worker/runtime/index.ts';
`,
  'src/shared/lib/g.ts': `import { x } from '../../core/domain/index.ts';
import { chunk } from 'es-toolkit';
import YAML from 'yaml';
import { isPresent } from './is-present.ts';
`,
  'src/contracts/worker/use-shared.ts': `import { isPresent } from '../../shared/lib/guards/index.ts';
`,
  'src/worker/runtime/use-shared.ts': `import { isPresent } from '../../shared/lib/guards/index.ts';
`,
  'src/worker/ports/use-shared.ts': `import { isPresent } from '../../shared/lib/guards/index.ts';
`,
};

const expected = [
  'src/adapters/llm/openai/d.ts:1',
  'src/adapters/llm/openai/d.ts:2',
  'src/adapters/vcs/gitlab/e.ts:1',
  'src/config/worker.ts:1',
  'src/contracts/worker/a.ts:1',
  'src/contracts/worker/a.ts:3',
  'src/core/b.ts:1',
  'src/core/b.ts:3',
  'src/core/b.ts:4',
  'src/entrypoints/worker/f.ts:1',
  'src/shared/lib/g.ts:1',
  'src/shared/lib/g.ts:3',
  'src/worker/runtime/c.ts:1',
  'src/worker/runtime/c.ts:2',
  'src/worker/runtime/c.ts:3',
  'src/worker/runtime/c.ts:4',
];

function relativePosix(rootDir, filename) {
  const file = filename.replaceAll('\\', '/');
  const root = rootDir.replaceAll('\\', '/').replace(/\/$/, '');
  const prefix = `${root}/`;
  return file.startsWith(prefix)
    ? file.slice(prefix.length)
    : file;
}

test('reports forbidden layer imports and ignores allowed ones', async (t) => {
  const cwd = await mkdtemp(join(tmpdir(), 'mira-layer-boundaries-'));
  t.after(() => rm(cwd, { force: true, recursive: true }));
  await Promise.all(
    Object.entries(fixtures).map(async ([relativePath, body]) => {
      const file = join(cwd, relativePath);
      await mkdir(dirname(file), { recursive: true });
      await writeFile(file, body);
    }),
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
      join(cwd, 'src'),
    ],
    { cwd, encoding: 'utf8' },
  );
  const parsed = JSON.parse(result.stdout);
  const actual = parsed.diagnostics
    .filter(({ code }) => code === 'mira(layer-boundaries)')
    .map((diagnostic) => {
      const line = diagnostic.labels[0].span.line;
      return `${relativePosix(cwd, diagnostic.filename)}:${line}`;
    })
    .sort();
  assert.deepEqual(actual, expected);
});
