/** Review command through the runtime with the generic CLI runner. */
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { createCliRunner } from '../../adapters/llm/cli/index.ts';
import { sampleReviewCommand } from '../../contracts/worker/fixtures.ts';
import {
  createDescribeHandler,
  createReplyHandler,
  createReviewHandler,
} from '../../worker/handlers/index.ts';
import { createRegistry, executeCommand, type ExecuteDeps } from '../../worker/runtime/index.ts';
import {
  FakeHarnessCatalog,
  FakeWorkspace,
  FakeWorkspaceProvider,
  createRecordingLogger,
  testHarnessPack,
} from '../../worker/testing/fakes.ts';

const FAKE_CLI = fileURLToPath(
  new URL('../../adapters/llm/cli/testdata/fake-cli.mjs', import.meta.url),
);
const REPLY = '{"verdict":"ok","summary":"S","findings":[]}';
const DIFF = [
  'diff --git a/src/parser.ts b/src/parser.ts',
  '--- a/src/parser.ts',
  '+++ b/src/parser.ts',
  '@@ -1 +1 @@',
  '-old',
  '+new',
].join('\n');

test('a review command succeeds through the cli runner', async () => {
  const scratchRoot = mkdtempSync(path.join(tmpdir(), 'mira-cli-engine-'));
  try {
    const deps: ExecuteDeps = {
      registry: createRegistry([
        createReviewHandler(),
        createDescribeHandler(),
        createReplyHandler(),
      ]),
      workspaces: new FakeWorkspaceProvider({ workspace: new FakeWorkspace({ diff: DIFF }) }),
      llm: createCliRunner({
        apiKey: { read: () => 'k' },
        scratchRoot,
        hostEnv: process.env,
      }),
      harness: new FakeHarnessCatalog(
        testHarnessPack({
          engines: ['cli'],
          params: {
            command: [process.execPath, FAKE_CLI, 'reply'],
            cwd: 'scratch',
            env: { MIRA_TEST_REPLY: REPLY },
          },
        }),
      ),
      clock: { now: () => new Date() },
      logger: createRecordingLogger(),
      workerId: 'worker-1',
      allowedModels: [],
    };
    const command = {
      ...sampleReviewCommand(),
      issuedAt: new Date().toISOString(),
      deadlineAt: new Date(Date.now() + 60_000).toISOString(),
    };
    const result = await executeCommand(command, deps);
    assert.equal(result.outcome.status, 'succeeded', JSON.stringify(result.outcome));
    assert.equal(result.adapter.name, 'cli');
    assert.equal(result.harnessRevision, 'test@00000000');
  } finally {
    rmSync(scratchRoot, { recursive: true, force: true });
  }
});
