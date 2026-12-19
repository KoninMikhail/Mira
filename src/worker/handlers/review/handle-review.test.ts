/** Review handler: empty diffs, retries, partial failure, and prompt shape. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { sampleReviewCommand } from '../../../contracts/worker/fixtures.ts';
import type {
  ChangedFile,
  CiContext,
  Finding,
  ReviewCommand,
  Strictness,
  TokenUsage,
} from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type HarnessPack,
  type LlmCapabilities,
  type LlmTask,
  type WorkerToolCatalog,
} from '../../ports/index.ts';
import type { HandlerContext } from '../../runtime/index.ts';
import {
  FakeClock,
  FakeLlmRunner,
  FakeWorkspace,
  TEST_HARNESS_FILES,
  createRecordingLogger,
  testHarnessPack,
  type FakeLlmStep,
} from '../../testing/index.ts';
import { EMPTY_REVIEW_SUMMARY } from './constants.ts';
import { createReviewHandler } from './handle-review.ts';

const RULES = '\n\n# Repository rules\nkeep tests';

const DIFF_TWO_FILES = [
  'diff --git a/src/a.ts b/src/a.ts',
  '--- a/src/a.ts',
  '+++ b/src/a.ts',
  '@@ -1 +1 @@',
  '-old',
  '+new',
  'diff --git a/src/b.ts b/src/b.ts',
  '--- a/src/b.ts',
  '+++ b/src/b.ts',
  '@@ -1 +1 @@',
  '-x',
  '+y',
].join('\n');

const VALID =
  '{"verdict":"risks","summary":"S","findings":[{"severity":"major","category":"bug","file_path":"src/a.ts","message":"M"}]}';

const DEGRADED_PREFIX = 'Review degraded after retry: model output could not be validated.';

function file(path: string): ChangedFile {
  return { path, isBinary: false, isNew: false, isDeleted: false };
}

function finding(
  severity: Finding['severity'],
  path: string,
  message: string,
): Record<string, string> {
  return { severity, category: 'bug', file_path: path, message };
}

function reviewJson(findings: Array<Record<string, string>>): string {
  return JSON.stringify({ verdict: 'risks', summary: 'S', findings });
}

interface HarnessOptions {
  steps?: FakeLlmStep[];
  capabilities?: Partial<LlmCapabilities>;
  usage?: TokenUsage;
  changedFiles?: ChangedFile[];
  strictness?: Strictness;
  ignoredGlobs?: string[];
  maxChunkTokens?: number;
  maxFindings?: number;
  attempts?: number;
  rulesMaxBytes?: number;
  omitCi?: boolean;
  template?: string;
  tools?: WorkerToolCatalog;
  signal?: AbortSignal;
  params?: Readonly<Record<string, unknown>>;
  homeDir?: string;
  pack?: HarnessPack;
}

function harness(options: HarnessOptions = {}): {
  ctx: HandlerContext<ReviewCommand>;
  llm: FakeLlmRunner;
  controller: AbortController;
  logger: ReturnType<typeof createRecordingLogger>;
} {
  const base = sampleReviewCommand();
  const payload = options.omitCi
    ? { trigger: base.payload.trigger, mode: base.payload.mode }
    : base.payload;
  const command: ReviewCommand = {
    ...base,
    mr: {
      ...base.mr,
      changedFiles: options.changedFiles ?? [file('src/a.ts'), file('src/b.ts')],
    },
    policy: {
      ...base.policy,
      strictness: options.strictness ?? base.policy.strictness,
      ignoredGlobs: options.ignoredGlobs ?? base.policy.ignoredGlobs,
      maxFindings: options.maxFindings ?? base.policy.maxFindings,
    },
    payload,
  };
  const llm = new FakeLlmRunner(options.steps ?? [], {
    ...(isPresent(options.capabilities)
      ? { capabilities: options.capabilities }
      : {}),
    ...(isPresent(options.usage)
      ? { usage: options.usage }
      : {}),
  });
  const controller = new AbortController();
  const logger = createRecordingLogger();
  const ctx: HandlerContext<ReviewCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: DIFF_TWO_FILES, rules: RULES }),
    llm,
    harness:
      options.pack
      ?? testHarnessPack({
        files: { 'prompts/review.md': options.template ?? 'T {{mr.title}}' },
        ...(isPresent(options.maxChunkTokens) || isPresent(options.attempts)
          ? {
              review: {
                ...(isPresent(options.maxChunkTokens)
                  ? { maxChunkTokens: options.maxChunkTokens }
                  : {}),
                ...(isPresent(options.attempts)
                  ? { attempts: options.attempts }
                  : {}),
              },
            }
          : {}),
        ...(isPresent(options.rulesMaxBytes)
          ? { repoRules: { maxBytes: options.rulesMaxBytes } }
          : {}),
        ...(isPresent(options.params)
          ? { params: options.params }
          : {}),
        ...(isPresent(options.homeDir)
          ? { homeDir: options.homeDir }
          : {}),
      }),
    tools: options.tools,
    signal: options.signal ?? controller.signal,
    deadlineAt: new Date(Date.now() + 60_000),
    logger,
    clock: new FakeClock(),
  };
  return { ctx, llm, controller, logger };
}

function userContent(task: LlmTask): string {
  const message = task.messages[1];
  assert.ok(message);
  return message.content;
}

void test('an ignored file set returns an empty review and does not call the model', async () => {
  const { ctx, llm } = harness({
    changedFiles: [file('yarn.lock')],
    ignoredGlobs: ['**/*.lock'],
  });
  const result = await createReviewHandler().handle(ctx);

  assert.deepEqual(result.output, {
    verdict: 'ok',
    summary: EMPTY_REVIEW_SUMMARY,
    findings: [],
  });
  assert.deepEqual(result.degradations, []);
  assert.equal(llm.tasks.length, 0);
  assert.equal(result.harnessRevision, 'test@00000000');
  assert.equal(result.usage, undefined);
});

void test('one unit sends the review prompt and returns the parsed finding', async () => {
  const { ctx, llm } = harness({ steps: [VALID] });
  const result = await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(llm.tasks.length, 1);
  assert.deepEqual(task.messages[0], {
    role: 'system',
    content: TEST_HARNESS_FILES['system/review.md'],
  });
  const user = userContent(task);
  assert.ok(user.startsWith('T Add parser'));
  assert.ok(user.includes('\n\n# Unified diff\ndiff --git a/src/a.ts'));
  assert.ok(user.endsWith(RULES));
  assert.deepEqual(task.output, { type: 'json', schemaName: 'review' });
  assert.equal(task.model, 'gpt-test');
  assert.equal(Object.hasOwn(task, 'workspaceDir'), false);
  assert.equal(Object.hasOwn(task, 'tools'), false);
  assert.equal(result.output.verdict, 'risks');
  assert.deepEqual(result.output.findings, [
    { severity: 'major', category: 'bug', filePath: 'src/a.ts', message: 'M' },
  ]);
  assert.deepEqual(result.degradations, []);
});

void test('invalid JSON is retried once and the second reply is accepted', async () => {
  const { ctx, llm } = harness({ steps: ['nope', VALID] });
  const result = await createReviewHandler().handle(ctx);
  assert.equal(result.output.verdict, 'risks');
  assert.equal(llm.tasks.length, 2);
});

void test('two invalid replies fail the unit after the last attempt', async () => {
  const { ctx, llm } = harness({ steps: ['nope', 'nope'] });
  await assert.rejects(createReviewHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.equal(error instanceof LlmError, false);
    assert.ok(error.message.startsWith(DEGRADED_PREFIX));
    return true;
  });
  assert.equal(llm.tasks.length, 2);
});

void test('an LlmError is not retried', async () => {
  const error = new LlmError('auth', 'bad key');
  const { ctx, llm } = harness({ steps: [error] });
  await assert.rejects(createReviewHandler().handle(ctx), (thrown: unknown) => thrown === error);
  assert.equal(llm.tasks.length, 1);
});

void test('one failed unit becomes a skipped-unit degradation', async () => {
  const { ctx, llm, logger } = harness({
    maxChunkTokens: 40,
    steps: [VALID, new LlmError('network', 'x')],
  });
  const result = await createReviewHandler().handle(ctx);
  assert.deepEqual(result.degradations, ['Skipped review units: unit-1']);
  assert.deepEqual(result.output.findings, [
    { severity: 'major', category: 'bug', filePath: 'src/a.ts', message: 'M' },
  ]);
  assert.equal(llm.tasks.length, 2);
  assert.deepEqual(
    logger.entries.filter((entry) => entry.message === 'review.unit.error'),
    [
      {
        level: 'warn',
        message: 'review.unit.error',
        fields: { commandId: ctx.command.commandId, unit: 'unit-1', error: 'x' },
      },
    ],
  );
});

void test('all units failing throws the last error', async () => {
  const second = new LlmError('network', 'b');
  const { ctx } = harness({
    maxChunkTokens: 40,
    steps: [new LlmError('network', 'a'), second],
  });
  await assert.rejects(createReviewHandler().handle(ctx), (thrown: unknown) => thrown === second);
});

void test('an aborted model call stops the handler before the next unit', async () => {
  const controller = new AbortController();
  const error = new LlmError('aborted', 'x');
  const { ctx, llm } = harness({
    maxChunkTokens: 40,
    signal: controller.signal,
    steps: [
      () => {
        controller.abort();
        return Promise.reject(error);
      },
    ],
  });
  await assert.rejects(createReviewHandler().handle(ctx), (thrown: unknown) => thrown === error);
  assert.equal(llm.tasks.length, 1);
});

void test('lenient strictness drops minor findings', async () => {
  const { ctx } = harness({
    strictness: 'lenient',
    steps: [reviewJson([finding('minor', 'src/a.ts', 'nit'), finding('major', 'src/a.ts', 'M')])],
  });
  const result = await createReviewHandler().handle(ctx);
  assert.deepEqual(result.output.findings, [
    { severity: 'major', category: 'bug', filePath: 'src/a.ts', message: 'M' },
  ]);
});

void test('maxFindings keeps a single finding', async () => {
  const { ctx } = harness({
    maxFindings: 1,
    steps: [reviewJson([finding('major', 'src/b.ts', 'B'), finding('major', 'src/a.ts', 'A')])],
  });
  const result = await createReviewHandler().handle(ctx);
  assert.equal(result.output.findings.length, 1);
  assert.equal(result.output.findings[0]?.severity, 'major');
});

void test('tools are sent only when the runner and the catalog both allow them', async () => {
  const tools: WorkerToolCatalog = {
    list: () => [{ name: 'lookup', description: 'Look up', inputSchema: { type: 'object' } }],
    call: () => Promise.resolve('ok'),
  };
  const withTools = harness({ steps: [VALID], capabilities: { tools: true }, tools });
  await createReviewHandler().handle(withTools.ctx);
  const enabled = withTools.llm.tasks[0];
  assert.ok(enabled);
  assert.equal(enabled.tools, tools);
  assert.equal(enabled.messages[0]?.content, TEST_HARNESS_FILES['system/review-tools.md']);

  const withoutTools = harness({ steps: [VALID], capabilities: { tools: false }, tools });
  await createReviewHandler().handle(withoutTools.ctx);
  const disabled = withoutTools.llm.tasks[0];
  assert.ok(disabled);
  assert.equal(Object.hasOwn(disabled, 'tools'), false);
  assert.equal(disabled.messages[0]?.content, TEST_HARNESS_FILES['system/review.md']);
});

void test('a workspace-capable runner receives the checkout directory', async () => {
  const { ctx, llm } = harness({ steps: [VALID], capabilities: { workspace: true } });
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(task.workspaceDir, ctx.workspace?.dir);
});

void test('token usage is summed across units', async () => {
  const { ctx } = harness({
    maxChunkTokens: 40,
    steps: [VALID, VALID],
    usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
  });
  const result = await createReviewHandler().handle(ctx);
  assert.deepEqual(result.usage, { inputTokens: 2, outputTokens: 2, totalTokens: 4 });
});

void test('a red CI status is rendered into the review prompt', async () => {
  const ci: CiContext = { status: 'red', failures: [{ jobName: 'test', status: 'failed' }] };
  const base = sampleReviewCommand();
  const { ctx, llm } = harness({
    template: 'C {{ci.status}}',
    steps: [VALID],
    changedFiles: [file('src/a.ts')],
  });
  ctx.command.payload = { ...base.payload, ci };
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.ok(userContent(task).startsWith('C red'));
});

void test('one invalid reply fails when the pack allows a single attempt', async () => {
  const { ctx, llm } = harness({ steps: ['nope'], attempts: 1 });
  await assert.rejects(createReviewHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.startsWith(DEGRADED_PREFIX));
    return true;
  });
  assert.equal(llm.tasks.length, 1);
});

void test('review passes non-empty pack params on the task', async () => {
  const { ctx, llm } = harness({ steps: [VALID], params: { temperature: 0.1 } });
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.deepEqual(task.params, { temperature: 0.1 });
});

void test('review passes the pack home directory on the task', async () => {
  const { ctx, llm } = harness({ steps: [VALID], homeDir: '/h' });
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(task.homeDir, '/h');
});

void test('review omits homeDir when the pack has none', async () => {
  const { ctx, llm } = harness({ steps: [VALID] });
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(Object.hasOwn(task, 'homeDir'), false);
});

void test('review omits params when the pack sets none', async () => {
  const { ctx, llm } = harness({ steps: [VALID] });
  await createReviewHandler().handle(ctx);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.equal(Object.hasOwn(task, 'params'), false);
});

function agentPack(maxChunkTokens?: number): HarnessPack {
  return testHarnessPack({
    review: {
      mode: 'agent',
      ...(isPresent(maxChunkTokens)
        ? { maxChunkTokens }
        : {}),
    },
    files: {
      'system/review-agent.md': 'agent system',
      'prompts/review-agent.md': 'agent {{mr.base_sha}} {{changed_files}}',
    },
  });
}

void test('agent mode reviews the whole MR in one call without the diff', async () => {
  const { ctx, llm } = harness({
    pack: agentPack(),
    capabilities: { workspace: true },
    steps: [VALID],
  });
  await createReviewHandler().handle(ctx);
  assert.equal(llm.tasks.length, 1);
  const task = llm.tasks[0];
  assert.ok(task);
  assert.deepEqual(task.messages[0], { role: 'system', content: 'agent system' });
  const user = userContent(task);
  assert.ok(user.includes(ctx.command.repo.diffRefs.baseSha));
  assert.ok(user.includes('src/a.ts'));
  assert.ok(user.includes('src/b.ts'));
  assert.equal(user.includes('# Unified diff'), false);
  assert.equal(task.workspaceDir, ctx.workspace?.dir);
});

void test('agent mode stays one call when the chunk budget is tiny', async () => {
  const { ctx, llm } = harness({
    pack: agentPack(1),
    capabilities: { workspace: true },
    steps: [VALID],
  });
  await createReviewHandler().handle(ctx);
  assert.equal(llm.tasks.length, 1);
});

void test('agent mode skips the model when every file is ignored', async () => {
  const { ctx, llm } = harness({
    pack: agentPack(),
    capabilities: { workspace: true },
    changedFiles: [file('yarn.lock')],
    ignoredGlobs: ['**/*.lock'],
  });
  const result = await createReviewHandler().handle(ctx);
  assert.equal(llm.tasks.length, 0);
  assert.equal(result.output.summary, EMPTY_REVIEW_SUMMARY);
});

void test('agent mode degrades after the pack attempt limit', async () => {
  const { ctx, llm } = harness({
    pack: agentPack(),
    capabilities: { workspace: true },
    steps: ['nope', 'nope'],
  });
  await assert.rejects(createReviewHandler().handle(ctx), (error: unknown) => {
    assert.ok(error instanceof Error);
    assert.ok(error.message.startsWith(DEGRADED_PREFIX));
    return true;
  });
  assert.equal(llm.tasks.length, ctx.harness.review.attempts);
  assert.equal(ctx.harness.review.attempts, 2);
});

void test('readRules receives the pack repository rules limit', async () => {
  const { ctx } = harness({ steps: [VALID], rulesMaxBytes: 123 });
  await createReviewHandler().handle(ctx);
  assert.ok(ctx.workspace instanceof FakeWorkspace);
  assert.equal(ctx.workspace.lastRulesMaxBytes, 123);
});
