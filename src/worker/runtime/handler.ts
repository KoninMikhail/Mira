/**
 * One handler per command kind. Handlers throw {@link HandlerFailure} for a
 * failure they already classified; everything else is classified by the runtime.
 */
import type {
  CommandByKind,
  OutputByKind,
  TokenUsage,
  WorkerCommand,
  WorkerFailure,
  WorkerKind,
} from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type {
  LlmRunner,
  HarnessPack,
  RepoWorkspace,
  WorkerClock,
  WorkerLogger,
  WorkerToolCatalog,
} from '../ports/index.ts';

export interface HandlerContext<C extends WorkerCommand> {
  command: C;
  workspace: RepoWorkspace | undefined;
  llm: LlmRunner;
  harness: HarnessPack;
  tools: WorkerToolCatalog | undefined;
  signal: AbortSignal;
  deadlineAt: Date;
  logger: WorkerLogger;
  clock: WorkerClock;
}

export interface HandlerOutput<O> {
  output: O;
  degradations: string[];
  usage?: TokenUsage;
  harnessRevision: string;
}

export interface KindHandler<K extends WorkerKind> {
  readonly kind: K;
  readonly needsWorkspace: boolean;
  handle(ctx: HandlerContext<CommandByKind[K]>): Promise<HandlerOutput<OutputByKind[K]>>;
}

export class HandlerFailure extends Error {
  readonly failure: WorkerFailure;

  constructor(failure: WorkerFailure, options?: { cause?: unknown }) {
    const cause = options?.cause;
    super(failure.message, isPresent(cause)
      ? { cause }
      : {});
    this.name = 'HandlerFailure';
    this.failure = failure;
  }
}
