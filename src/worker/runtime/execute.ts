/**
 * Runs one command under its deadline. Every path returns a result; this
 * function does not throw.
 */
import {
  WORKER_SCHEMA_VERSION,
  type AdapterInfo,
  type OutputByKind,
  type TokenUsage,
  type WorkerCommand,
  type WorkerFailure,
  type WorkerKind,
  type WorkerOutcome,
  type WorkerResult,
} from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import { packSupportsEngine } from '../harness/index.ts';
import type {
  LlmRunner,
  HarnessCatalog,
  RepoWorkspace,
  WorkerClock,
  WorkerLogger,
  WorkerMetrics,
  WorkerToolCatalog,
  WorkspaceProvider,
} from '../ports/index.ts';
import { classifyError } from './classify-error.ts';
import { handlerFor } from './handler-for.ts';
import type { HandlerContext, HandlerOutput, KindHandler } from './handler.ts';
import { redactMessage } from './redact-message.ts';
import type { HandlerRegistry } from './types.ts';

export interface ExecuteDeps {
  registry: HandlerRegistry;
  workspaces: WorkspaceProvider;
  llm: LlmRunner;
  harness: HarnessCatalog;
  tools?: ReadonlyMap<string, WorkerToolCatalog>;
  clock: WorkerClock;
  logger: WorkerLogger;
  metrics?: WorkerMetrics;
  workerId: string;
  allowedModels: readonly string[];
}

const NONE_ADAPTER: AdapterInfo = { name: 'none', version: '0' };

interface ResultFields {
  adapter: AdapterInfo;
  harnessRevision: string;
  usage?: TokenUsage;
  outcome: WorkerOutcome<OutputByKind[WorkerKind]>;
}

export async function executeCommand(
  command: WorkerCommand,
  deps: ExecuteDeps,
): Promise<WorkerResult> {
  const started = deps.clock.now();
  const startedAt = started.toISOString();
  const deadline = new Date(command.deadlineAt);
  const blocked = blockedFailure(command, deps, started, deadline);
  if (isPresent(blocked))
    return deliver(
      command,
      deps,
      started,
      failedResult(command, deps, startedAt, NONE_ADAPTER, '', blocked),
    );

  const handler = handlerFor(deps.registry, command.kind);
  if (!isPresent(handler)) {
    const failure = wireFailure(
      'invalid-command',
      'invalid',
      `kind "${command.kind}" is not enabled on this worker`,
    );
    return deliver(
      command,
      deps,
      started,
      failedResult(command, deps, startedAt, NONE_ADAPTER, '', failure),
    );
  }

  return runWithinDeadline(command, deps, started, startedAt, deadline, handler);
}

function blockedFailure(
  command: WorkerCommand,
  deps: ExecuteDeps,
  started: Date,
  deadline: Date,
): WorkerFailure | undefined {
  const startedMs = started.getTime();
  const deadlineMs = deadline.getTime();
  if (startedMs >= deadlineMs)
    return wireFailure('deadline', 'timeout', 'deadline passed before start');
  if (deps.allowedModels.length > 0 && !deps.allowedModels.includes(command.model))
    return wireFailure(
      'invalid-command',
      'model',
      `model "${command.model}" is not allowed on this worker`,
    );
  const pack = deps.harness.forModel(command.model);
  if (!packSupportsEngine(pack, deps.llm.name))
    return wireFailure(
      'invalid-command',
      'model',
      `harness pack "${pack.name}" does not support engine "${deps.llm.name}"`,
    );
  return undefined;
}

function wireFailure(
  failureClass: WorkerFailure['class'],
  code: WorkerFailure['code'],
  message: string,
): WorkerFailure {
  return { class: failureClass, code, message: redactMessage(message) };
}

async function runWithinDeadline(
  command: WorkerCommand,
  deps: ExecuteDeps,
  started: Date,
  startedAt: string,
  deadline: Date,
  handler: KindHandler<WorkerKind>,
): Promise<WorkerResult> {
  const controller = new AbortController();
  const remaining = deadline.getTime() - deps.clock.now().getTime();
  const timer = setTimeout(() => {
    controller.abort();
  }, remaining);
  const adapter: AdapterInfo = { name: deps.llm.name, version: deps.llm.version };
  let workspace: RepoWorkspace | undefined;
  try {
    if (handler.needsWorkspace)
      workspace = await deps.workspaces.open({
        target: command.target,
        repo: command.repo,
        signal: controller.signal,
      });
    if (controller.signal.aborted)
      throw new Error('deadline');
    const output = await raceHandler(
      handler,
      contextFor(command, deps, workspace, controller.signal, deadline),
    );
    return deliver(
      command,
      deps,
      started,
      succeededResult(command, deps, startedAt, adapter, output),
    );
  } catch (error) {
    const nowMs = deps.clock.now().getTime();
    const deadlineExpired = controller.signal.aborted || nowMs >= deadline.getTime();
    const failure = classifyError(error, { deadlineExpired });
    return deliver(
      command,
      deps,
      started,
      failedResult(command, deps, startedAt, adapter, '', failure),
    );
  } finally {
    clearTimeout(timer);
    await disposeWorkspace(workspace, deps.logger);
  }
}

function contextFor(
  command: WorkerCommand,
  deps: ExecuteDeps,
  workspace: RepoWorkspace | undefined,
  signal: AbortSignal,
  deadlineAt: Date,
): HandlerContext<WorkerCommand> {
  const harness = deps.harness.forModel(command.model);
  return {
    command,
    workspace,
    llm: deps.llm,
    harness,
    tools: deps.tools?.get(harness.name),
    signal,
    deadlineAt,
    logger: deps.logger,
    clock: deps.clock,
  };
}

function raceHandler(
  handler: KindHandler<WorkerKind>,
  ctx: HandlerContext<WorkerCommand>,
): Promise<HandlerOutput<OutputByKind[WorkerKind]>> {
  const abort = waitForAbort(ctx.signal);
  // handle() is typed per kind; the registry only returns the handler for this command.
  const handling = runHandler(handler, ctx);
  return Promise.race([handling, abort.promise]).finally(() => {
    abort.stop();
  });
}

function runHandler(
  handler: KindHandler<WorkerKind>,
  ctx: HandlerContext<WorkerCommand>,
): Promise<HandlerOutput<OutputByKind[WorkerKind]>> {
  return handler.handle(ctx);
}

function waitForAbort(signal: AbortSignal): { promise: Promise<never>; stop(): void } {
  let stop = (): void => {};
  const promise = new Promise<never>((_resolve, reject) => {
    const onAbort = (): void => {
      signal.removeEventListener('abort', onAbort);
      reject(new Error('deadline'));
    };
    stop = () => {
      signal.removeEventListener('abort', onAbort);
    };
    if (signal.aborted) {
      onAbort();
      return;
    }
    signal.addEventListener('abort', onAbort);
  });
  return { promise, stop };
}

function failedResult(
  command: WorkerCommand,
  deps: ExecuteDeps,
  startedAt: string,
  adapter: AdapterInfo,
  harnessRevision: string,
  failure: WorkerFailure,
): WorkerResult {
  return assemble(command, deps, startedAt, {
    adapter,
    harnessRevision,
    outcome: { status: 'failed', failure },
  });
}

function succeededResult(
  command: WorkerCommand,
  deps: ExecuteDeps,
  startedAt: string,
  adapter: AdapterInfo,
  output: HandlerOutput<OutputByKind[WorkerKind]>,
): WorkerResult {
  return assemble(command, deps, startedAt, {
    adapter,
    harnessRevision: output.harnessRevision,
    ...(isPresent(output.usage)
      ? { usage: output.usage }
      : {}),
    outcome: { status: 'succeeded', output: output.output, degradations: output.degradations },
  });
}

function assemble(
  command: WorkerCommand,
  deps: ExecuteDeps,
  startedAt: string,
  fields: ResultFields,
): WorkerResult {
  const result = {
    schemaVersion: WORKER_SCHEMA_VERSION,
    kind: command.kind,
    commandId: command.commandId,
    attempt: command.attempt,
    route: command.route,
    model: command.model,
    headSha: command.target.headSha,
    workerId: deps.workerId,
    startedAt,
    finishedAt: deps.clock.now().toISOString(),
    adapter: fields.adapter,
    harnessRevision: fields.harnessRevision,
    outcome: fields.outcome,
    ...(isPresent(fields.usage)
      ? { usage: fields.usage }
      : {}),
  };
  // kind and outcome come from the same command
  return result as WorkerResult;
}

function deliver(
  command: WorkerCommand,
  deps: ExecuteDeps,
  started: Date,
  result: WorkerResult,
): WorkerResult {
  const status = result.outcome.status;
  const failure = status === 'failed'
    ? result.outcome.failure
    : undefined;
  const durationMs = deps.clock.now().getTime() - started.getTime();
  deps.logger.info('command.finished', {
    commandId: command.commandId,
    kind: command.kind,
    attempt: command.attempt,
    status,
    durationMs,
    ...(isPresent(failure)
      ? { failureClass: failure.class }
      : {}),
  });
  const seconds = durationMs / 1000;
  if (status === 'succeeded')
    deps.metrics?.commandFinished(command.kind, 'succeeded', seconds);
  else if (isPresent(failure))
    deps.metrics?.commandFinished(command.kind, failure.class, seconds);
  if (isPresent(result.usage))
    deps.metrics?.tokensUsed(command.model, result.usage);
  return result;
}

async function disposeWorkspace(
  workspace: RepoWorkspace | undefined,
  logger: WorkerLogger,
): Promise<void> {
  if (!isPresent(workspace))
    return;
  try {
    await workspace.dispose();
  } catch (error) {
    logger.warn('workspace.dispose_failed', { error: String(error) });
  }
}
