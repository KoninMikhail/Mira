import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';

import {
  sampleDescribeCommand,
  sampleReviewCommand,
  sampleReviewResult,
} from '../../contracts/worker/fixtures.ts';
import type { WorkerCommand, WorkerKind } from '../../contracts/worker/index.ts';
import type { ReviewResult } from '../../contracts/worker/review-output.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { WorkspaceError, type WorkerClock, type WorkerToolCatalog } from '../ports/index.ts';
import {
  createRecordingLogger,
  FakeClock,
  FakeLlmRunner,
  FakeHarnessCatalog,
  testHarnessPack,
  FakeWorkspace,
  FakeWorkspaceProvider,
} from '../testing/index.ts';
import { createRegistry } from './create-registry.ts';
import { executeCommand, type ExecuteDeps } from './execute.ts';
import {
  HandlerFailure,
  type HandlerContext,
  type HandlerOutput,
  type KindHandler,
} from './handler.ts';
import type { HandlerRegistry } from './types.ts';

function reviewOutput(): HandlerOutput<ReviewResult> {
  const sample = sampleReviewResult();
  if (sample.outcome.status !== 'succeeded')
    throw new Error('fixture outcome');
  return {
    output: sample.outcome.output,
    degradations: [],
    harnessRevision: 'review.test@0',
  };
}

function reviewHandler(
  needsWorkspace: boolean,
  handle: (ctx: HandlerContext<WorkerCommand>) => Promise<HandlerOutput<ReviewResult>>,
): KindHandler<WorkerKind> {
  return { kind: 'review', needsWorkspace, handle };
}

function build(options?: {
  clock?: WorkerClock;
  allowedModels?: readonly string[];
  handlers?: ReadonlyArray<KindHandler<WorkerKind>>;
  workspace?: FakeWorkspace;
  openError?: Error;
}): {
  clock: WorkerClock;
  logger: ReturnType<typeof createRecordingLogger>;
  workspaces: FakeWorkspaceProvider;
  deps: ExecuteDeps;
} {
  const clock = options?.clock ?? new FakeClock();
  const logger = createRecordingLogger();
  const llm = new FakeLlmRunner([]);
  const workspaceOptions: { workspace?: FakeWorkspace; openError?: Error } = {};
  if (isPresent(options?.workspace))
    workspaceOptions.workspace = options.workspace;
  if (isPresent(options?.openError))
    workspaceOptions.openError = options.openError;
  const workspaces = new FakeWorkspaceProvider(workspaceOptions);
  const registry: HandlerRegistry = createRegistry(options?.handlers ?? []);
  return {
    clock,
    logger,
    workspaces,
    deps: {
      registry,
      workspaces,
      llm,
      harness: new FakeHarnessCatalog(),
      clock,
      logger,
      workerId: 'worker-1',
      allowedModels: options?.allowedModels ?? [],
    },
  };
}

test('deadline already passed fails before the handler starts', async () => {
  let called = false;
  const handler = reviewHandler(true, () => {
    called = true;
    return Promise.reject(new Error('should not run'));
  });
  const { deps, workspaces } = build({
    clock: new FakeClock(new Date('2026-01-01T00:16:00.000Z')),
    handlers: [handler],
  });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.deepEqual(result.outcome.failure, {
    class: 'deadline',
    code: 'timeout',
    message: 'deadline passed before start',
  });
  assert.deepEqual(result.adapter, { name: 'none', version: '0' });
  assert.equal(result.harnessRevision, '');
  assert.equal(called, false);
  assert.equal(workspaces.opened.length, 0);
});

test('a model outside allowedModels is rejected', async () => {
  const { deps } = build({ allowedModels: ['other'] });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.deepEqual(result.outcome.failure, {
    class: 'invalid-command',
    code: 'model',
    message: 'model "gpt-test" is not allowed on this worker',
  });
});

test('an unknown kind is rejected', async () => {
  const { deps } = build();
  const result = await executeCommand(sampleDescribeCommand(), deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.deepEqual(result.outcome.failure, {
    class: 'invalid-command',
    code: 'invalid',
    message: 'kind "describe" is not enabled on this worker',
  });
});

test('a review handler with a workspace succeeds and is logged', async () => {
  let seen: HandlerContext<WorkerCommand> | undefined;
  const handler = reviewHandler(true, (ctx) => {
    seen = ctx;
    return Promise.resolve({
      ...reviewOutput(),
      degradations: ['d1'],
      usage: { inputTokens: 1, outputTokens: 2, totalTokens: 3 },
    });
  });
  const clock = new FakeClock();
  const startedAt = clock.now().toISOString();
  const { deps, workspaces, logger } = build({ clock, handlers: [handler] });
  const command = sampleReviewCommand();
  const result = await executeCommand(command, deps);
  assert.equal(result.outcome.status, 'succeeded');
  if (result.outcome.status !== 'succeeded')
    return;
  assert.deepEqual(result.outcome.degradations, ['d1']);
  assert.deepEqual(result.usage, { inputTokens: 1, outputTokens: 2, totalTokens: 3 });
  assert.equal(result.harnessRevision, 'review.test@0');
  assert.deepEqual(result.adapter, { name: 'fake', version: '0.0.0' });
  assert.equal(result.commandId, command.commandId);
  assert.equal(result.kind, 'review');
  assert.equal(result.attempt, command.attempt);
  assert.equal(result.route, command.route);
  assert.equal(result.model, command.model);
  assert.equal(result.headSha, command.target.headSha);
  assert.equal(result.workerId, 'worker-1');
  assert.equal(result.startedAt, startedAt);
  assert.equal(workspaces.opened.length, 1);
  const opened = workspaces.opened[0];
  assert.ok(opened);
  assert.deepEqual(opened.target, command.target);
  assert.deepEqual(opened.repo, command.repo);
  assert.equal(workspaces.workspace.disposed, 1);
  assert.ok(seen);
  assert.ok(seen.workspace);
  assert.deepEqual(seen.deadlineAt, new Date(command.deadlineAt));
  const finished = logger.entries.find((entry) => entry.message === 'command.finished');
  assert.equal(finished?.level, 'info');
  assert.equal(finished?.fields?.['commandId'], command.commandId);
  assert.equal(finished?.fields?.['kind'], 'review');
  assert.equal(finished?.fields?.['attempt'], 1);
  assert.equal(finished?.fields?.['status'], 'succeeded');
  assert.equal(typeof finished?.fields?.['durationMs'], 'number');
});

test('a handler that does not need a workspace does not open one', async () => {
  let workspace: HandlerContext<WorkerCommand>['workspace'];
  const handler = reviewHandler(false, (ctx) => {
    workspace = ctx.workspace;
    return Promise.resolve(reviewOutput());
  });
  const { deps, workspaces } = build({ handlers: [handler] });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'succeeded');
  assert.equal(workspaces.opened.length, 0);
  assert.equal(workspace, undefined);
});

test('HandlerFailure is classified and the workspace is disposed', async () => {
  const handler = reviewHandler(true, () =>
    Promise.reject(new HandlerFailure({ class: 'permanent', code: 'output', message: 'empty' })),
  );
  const { deps, workspaces } = build({ handlers: [handler] });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.deepEqual(result.outcome.failure, {
    class: 'permanent',
    code: 'output',
    message: 'empty',
  });
  assert.deepEqual(result.adapter, { name: 'fake', version: '0.0.0' });
  assert.equal(workspaces.workspace.disposed, 1);
});

test('a workspace open failure is stale input and does not call the handler', async () => {
  let called = false;
  const handler = reviewHandler(true, () => {
    called = true;
    return Promise.reject(new Error('should not run'));
  });
  const { deps } = build({
    handlers: [handler],
    openError: new WorkspaceError('missing-sha', 'head gone'),
  });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.equal(result.outcome.failure.class, 'stale-input');
  assert.equal(result.outcome.failure.code, 'checkout');
  assert.equal(called, false);
});

test('a handler that outlives the deadline fails and the signal aborts', async () => {
  let signal: AbortSignal | undefined;
  const handler = reviewHandler(false, (ctx) => {
    signal = ctx.signal;
    return new Promise(() => {});
  });
  const command = {
    ...sampleReviewCommand(),
    deadlineAt: new Date(Date.now() + 100).toISOString(),
  };
  const { deps } = build({ clock: { now: () => new Date() }, handlers: [handler] });
  const result = await Promise.race([
    executeCommand(command, deps),
    sleep(1000).then(() => {
      throw new Error('deadline case exceeded 1s');
    }),
  ]);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.deepEqual(result.outcome.failure, {
    class: 'deadline',
    code: 'timeout',
    message: 'deadline passed during execution',
  });
  assert.equal(signal?.aborted, true);
});

test('a dispose failure is logged and the result still succeeds', async () => {
  class ThrowingWorkspace extends FakeWorkspace {
    override async dispose(): Promise<void> {
      await super.dispose();
      throw new Error('disk');
    }
  }
  const handler = reviewHandler(true, () => Promise.resolve(reviewOutput()));
  const { deps, logger } = build({ handlers: [handler], workspace: new ThrowingWorkspace() });
  const result = await executeCommand(sampleReviewCommand(), deps);
  assert.equal(result.outcome.status, 'succeeded');
  const warned = logger.entries.find((entry) => entry.message === 'workspace.dispose_failed');
  assert.equal(warned?.level, 'warn');
});

test('harnessRevision is the revision of the pack chosen for the model', async () => {
  const handler = reviewHandler(false, (ctx) =>
    Promise.resolve({ ...reviewOutput(), harnessRevision: ctx.harness.revision }),
  );
  const { deps } = build({ handlers: [handler] });
  deps.harness = new FakeHarnessCatalog(testHarnessPack(), {
    special: testHarnessPack({ name: 'special', revision: 'special@12345678' }),
  });
  const command = { ...sampleReviewCommand(), model: 'special' };
  const result = await executeCommand(command, deps);
  assert.equal(result.harnessRevision, 'special@12345678');
});

test('a command receives the tool catalog of its own pack', async () => {
  const catalogX: WorkerToolCatalog = {
    list: () => [],
    call: () => Promise.resolve(''),
  };
  const seen: Array<WorkerToolCatalog | undefined> = [];
  const handler = reviewHandler(false, (ctx) => {
    seen.push(ctx.tools);
    return Promise.resolve(reviewOutput());
  });
  const { deps } = build({ handlers: [handler] });
  deps.harness = new FakeHarnessCatalog(testHarnessPack(), {
    claude: testHarnessPack({ name: 'claude' }),
  });
  deps.tools = new Map([['claude', catalogX]]);
  await executeCommand({ ...sampleReviewCommand(), model: 'claude' }, deps);
  await executeCommand(sampleReviewCommand(), deps);
  assert.equal(seen[0], catalogX);
  assert.equal(seen[1], undefined);
});

test('a pack that does not support the engine fails without a model call', async () => {
  const llm = new FakeLlmRunner([]);
  const { deps } = build();
  deps.llm = llm;
  deps.harness = new FakeHarnessCatalog(testHarnessPack(), {
    claude: testHarnessPack({ name: 'claude', engines: ['anthropic'] }),
  });
  const result = await executeCommand({ ...sampleReviewCommand(), model: 'claude' }, deps);
  assert.equal(result.outcome.status, 'failed');
  if (result.outcome.status !== 'failed')
    return;
  assert.equal(result.outcome.failure.class, 'invalid-command');
  assert.equal(result.outcome.failure.code, 'model');
  assert.equal(
    result.outcome.failure.message,
    'harness pack "claude" does not support engine "fake"',
  );
  assert.equal(llm.tasks.length, 0);
});
