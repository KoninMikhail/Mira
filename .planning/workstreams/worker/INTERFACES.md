# Worker workstream: canonical interfaces

This file is the **single source of truth** for every type, function signature,
constant, environment variable, and wire name used by the worker plans.
When a plan, a spec, or `docs/04-architecture/worker-layer.md` disagrees with
this file, this file wins. Fix the other document in the same commit.

Rules for implementers:

- Copy signatures **exactly**: names, optionality, readonly, union members, order of fields.
- Do not add exported symbols that are not listed here unless the plan says so.
  Private helpers inside a module are fine.
- TypeScript settings that bite: `exactOptionalPropertyTypes` (never assign
  `undefined` to an optional field; omit the key instead), `noUncheckedIndexedAccess`
  (array/record reads are `T | undefined`), `noPropertyAccessFromIndexSignature`
  (use `record['key']` on index signatures), `verbatimModuleSyntax` (type-only
  imports use `import type`). Relative imports end in `.ts`.
- Tests: `import assert from 'node:assert/strict'; import { test } from 'node:test';`,
  co-located `*.test.ts` next to the module.

---

## 1. Layer map and import rules

| Directory | May import (relative, inside `src/`) | Must not import |
| --- | --- | --- |
| `src/contracts/worker/` | `src/contracts/worker/` only; Node built-ins (`node:buffer`) | everything else in `src/` |
| `src/worker/` | `src/contracts/`, `src/worker/` | `src/core/`, `src/adapters/`, `src/config/`, `src/entrypoints/`, `src/observability/`, `src/tools/` |
| `src/core/` | as today, plus `src/contracts/` | `src/worker/` |
| `src/adapters/llm/`, `src/adapters/workspace/`, `src/adapters/prompts/` | `src/contracts/`, `src/worker/ports/`, own adapter dir, `src/adapters/tools/` | `src/core/`, `src/config/`, `src/entrypoints/`, `src/worker/` outside `ports/` |
| other `src/adapters/*` | as today, plus `src/contracts/` and `src/worker/ports/` (e.g. Rabbit implements `CommandSource`) | `src/worker/` outside `ports/` |
| `src/config/worker.ts` | `src/contracts/`, Node built-ins | `src/core/`, `src/worker/` (except `src/worker/ports/`) |
| `src/entrypoints/worker/` | anything except `src/core/` | `src/core/` |
| `src/entrypoints/` (other) | anything | — |

Enforced by the oxlint rule `mira/layer-boundaries` (Phase 1, plan 01-02).

"Own adapter dir" for `src/adapters/llm/<sdk>/` (`openai`, `anthropic`, `cursor`, `opencode`) includes the shared files of
`src/adapters/llm/`: `secret.ts`, `redact.ts`, and `contract/` (tests only). One SDK directory never imports another SDK directory.

---

## 2. Contracts — `src/contracts/worker/`

Files: `review-output.ts`, `context.ts`, `envelope.ts`, `commands.ts`,
`results.ts`, `codec.ts`, `index.ts` (barrel re-exporting all of them).

### 2.1 `review-output.ts` (moved from `src/core/domain/index.ts`, bodies unchanged)

```ts
export type Severity = 'critical' | 'major' | 'minor';
export type Verdict = 'ok' | 'risks' | 'blockers';
export type FindingCategory = 'bug' | 'security' | 'perf' | 'requirements' | 'maintainability' | 'style';
export type Confidence = 'high' | 'medium' | 'low';
export interface Finding { /* copy from core/domain verbatim, including JSDoc */ }
export interface ReviewResult { /* copy verbatim: verdict, summary, findings, degradations? */ }
```

These unions match `src/core/domain/index.ts` at commit `1e0a64d`. Move the
declarations **verbatim** (with JSDoc). If the file changed since, the file wins.

Other unions at `1e0a64d`: `CiReviewStatus = 'green' | 'red' | 'none' | 'timeout'`,
`Strictness = 'strict' | 'balanced' | 'lenient'`, `ReviewLocale = 'ru' | 'en'`,
`ContextBudgetEstimate = 'bytes' | 'tokenizer'` (move it too and use it in `ContextBudget`).

### 2.2 `context.ts`

```ts
// Moved verbatim from src/core/domain/index.ts:
export type TriggerKind = 'open' | 'ready' | 'push' | 'reopen' | 'chatops' | 'poll' | 'manual';
export interface ChangedFile { path: string; oldPath?: string; isBinary: boolean; isNew: boolean; isDeleted: boolean; }
export type CiReviewStatus = /* verbatim */;
export interface CiFailure { jobName: string; status: string; excerpt?: string; }   // verbatim
export interface CiContext { status: CiReviewStatus; failures: CiFailure[]; }       // verbatim

// Moved verbatim from src/core/policy/types.ts:
export type Strictness = /* verbatim */;
export type ReviewLocale = /* verbatim */;
export interface ContextBudget { maxChunkTokens: number; estimate: 'bytes' | 'tokenizer'; }

// New:
export interface TargetRef {
  projectId: string;    // GitLab id or path, exactly as core uses it today
  projectPath: string;  // `group/sub/project`; today equal to projectId
  mrIid: number;
  headSha: string;      // the SHA core expects the worker to review
}

export interface DiffRefs { baseSha: string; startSha: string; headSha: string; }

export interface RepoRef {
  httpUrl: string;       // https clone URL WITHOUT credentials, e.g. https://gitlab.example.com/group/proj.git
  diffRefs: DiffRefs;
  sourceBranch: string;
  targetBranch: string;
}

export interface MrSnapshot {
  title: string;
  description: string;
  author?: string;
  changedFiles: ChangedFile[];
}

export interface PolicySnapshot {
  locale: ReviewLocale;
  strictness: Strictness;
  ignoredGlobs: string[];
  contextBudget: ContextBudget;
  profile?: string;
  maxFindings: number;   // core sends DEFAULT_MAX_FINDINGS (50) today
}

export interface ThreadMessage { role: 'mira' | 'user'; author?: string; body: string; }
```

`src/core/domain/index.ts` and `src/core/policy/types.ts` replace the moved
declarations with `export type { ... } from '../../contracts/worker/index.ts';`
so no other core import changes.

### 2.3 `envelope.ts`

```ts
export const WORKER_SCHEMA_VERSION = 1;
export type WorkerSchemaVersion = typeof WORKER_SCHEMA_VERSION;
export type WorkerKind = 'review' | 'describe' | 'reply';
export const WORKER_KINDS: readonly WorkerKind[] = ['review', 'describe', 'reply'];
export const MAX_COMMAND_BYTES = 1_048_576;
export const MAX_RESULT_BYTES = 1_048_576;
export const ROUTE_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,62}$/;
export function isWorkerKind(value: unknown): value is WorkerKind;
```

### 2.4 `commands.ts`

```ts
import type { CiContext, MrSnapshot, PolicySnapshot, RepoRef, TargetRef, ThreadMessage, TriggerKind } from './context.ts';
import type { WorkerKind, WorkerSchemaVersion } from './envelope.ts';

export interface ReviewPayload { trigger: TriggerKind; mode: 'standard' | 'full'; ci?: CiContext; }
export interface DescribePayload { request: ThreadMessage; thread: ThreadMessage[]; }
export interface ReplyPayload {
  channel: 'thread' | 'root';
  discussionId?: string;
  question: ThreadMessage;
  thread: ThreadMessage[];
  ci?: CiContext;
}

export interface PayloadByKind { review: ReviewPayload; describe: DescribePayload; reply: ReplyPayload; }

export interface WorkerCommandOf<K extends WorkerKind> {
  schemaVersion: WorkerSchemaVersion;
  kind: K;
  commandId: string;     // non-empty, <= 200 chars
  attempt: number;       // integer >= 1
  issuedAt: string;      // ISO-8601 UTC
  deadlineAt: string;    // ISO-8601 UTC, > issuedAt
  route: string;         // matches ROUTE_NAME_PATTERN
  model: string;         // non-empty
  target: TargetRef;
  repo: RepoRef;
  mr: MrSnapshot;
  policy: PolicySnapshot;
  payload: PayloadByKind[K];
}

export type ReviewCommand = WorkerCommandOf<'review'>;
export type DescribeCommand = WorkerCommandOf<'describe'>;
export type ReplyCommand = WorkerCommandOf<'reply'>;
export type WorkerCommand = ReviewCommand | DescribeCommand | ReplyCommand;
export interface CommandByKind { review: ReviewCommand; describe: DescribeCommand; reply: ReplyCommand; }
```

### 2.5 `results.ts`

```ts
import type { WorkerKind, WorkerSchemaVersion } from './envelope.ts';
import type { ReviewResult } from './review-output.ts';

export type FailureClass = 'transient' | 'permanent' | 'deadline' | 'stale-input' | 'invalid-command';
export type FailureCode =
  | 'auth' | 'model' | 'network' | 'output' | 'checkout' | 'timeout' | 'rate-limit' | 'invalid' | 'internal';
export const FAILURE_CLASSES: readonly FailureClass[];   // same order as the union
export const FAILURE_CODES: readonly FailureCode[];      // same order as the union

export interface WorkerFailure { class: FailureClass; code: FailureCode; message: string; } // message <= 400 chars, redacted

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}

export interface DescribeOutput { description: string; }
export interface ReplyOutput { body: string; }
export interface OutputByKind { review: ReviewResult; describe: DescribeOutput; reply: ReplyOutput; }

export type WorkerOutcome<O> =
  | { status: 'succeeded'; output: O; degradations: string[] }
  | { status: 'failed'; failure: WorkerFailure };

export interface AdapterInfo { name: string; version: string; }

export interface WorkerResultOf<K extends WorkerKind> {
  schemaVersion: WorkerSchemaVersion;
  kind: K;
  commandId: string;
  attempt: number;
  route: string;
  model: string;
  headSha: string;       // command.target.headSha echoed back ('' only for invalid-command results)
  workerId: string;
  startedAt: string;     // ISO
  finishedAt: string;    // ISO
  adapter: AdapterInfo;  // { name: 'none', version: '0' } when no LLM call happened
  promptRevision: string; // '' when no prompt was rendered
  usage?: TokenUsage;
  outcome: WorkerOutcome<OutputByKind[K]>;
}

export type ReviewWorkerResult = WorkerResultOf<'review'>;
export type DescribeWorkerResult = WorkerResultOf<'describe'>;
export type ReplyWorkerResult = WorkerResultOf<'reply'>;
export type WorkerResult = ReviewWorkerResult | DescribeWorkerResult | ReplyWorkerResult;
```

### 2.6 `codec.ts`

```ts
export type ContractErrorCode = 'malformed' | 'unversioned' | 'unsupported-version' | 'unknown-kind' | 'too-large';

export class ContractError extends Error {
  readonly code: ContractErrorCode;
  readonly path: string;            // JSON path of the offending field, '' for whole-message errors, e.g. 'payload.thread[2].role'
  constructor(code: ContractErrorCode, message: string, path?: string);  // name = 'ContractError'
}

export interface CommandHeader {
  commandId: string;
  kind: WorkerKind;
  attempt: number;
  route: string;
  model: string;
  headSha: string;
}

export function validateCommand(value: unknown): WorkerCommand;      // throws ContractError
export function validateResult(value: unknown): WorkerResult;        // throws ContractError
export function encodeCommand(command: WorkerCommand): Buffer;       // validate → JSON.stringify → Buffer (utf8); too-large if > MAX_COMMAND_BYTES
export function decodeCommand(bytes: Buffer | string): WorkerCommand; // size check → JSON.parse (malformed on SyntaxError) → validateCommand
export function encodeResult(result: WorkerResult): Buffer;
export function decodeResult(bytes: Buffer | string): WorkerResult;
export function peekCommandHeader(bytes: Buffer | string): CommandHeader | undefined; // never throws
```

Validation order (both commands and results):

1. Size: byte length (`Buffer.byteLength(x, 'utf8')` for strings) `> MAX_*_BYTES` → `too-large`.
2. JSON parse failure → `malformed` (path `''`).
3. Value is not a plain object (null, array, primitive) → `malformed` (path `''`).
4. `schemaVersion` missing → `unversioned` (path `schemaVersion`).
5. `schemaVersion !== 1` → `unsupported-version` (path `schemaVersion`). Message includes the received value.
6. `kind` not in `WORKER_KINDS` → `unknown-kind` (path `kind`).
7. Every other field → `malformed` with the field path.

Decoders return a **fresh object with only known fields** (unknown keys are
dropped, not rejected). Optional fields are omitted from the output when
absent in the input (never set to `undefined`).

`peekCommandHeader` returns a header only when the input parses as JSON and
`commandId` is a non-empty string, `kind` is a `WorkerKind`, and `attempt` is
an integer `>= 1`. `route`, `model`, and `target.headSha` fall back to `''`
when missing or not strings.

---

## 3. Worker ports — `src/worker/ports/`

Files: `llm.ts`, `workspace.ts`, `prompts.ts`, `tools.ts`, `transport.ts`,
`observability.ts`, `index.ts` (barrel).

### 3.1 `observability.ts`

```ts
export type LogFields = Record<string, unknown>;
export interface WorkerLogger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}
export interface WorkerClock { now(): Date; }
export interface WorkerMetrics {
  commandFinished(kind: WorkerKind, outcome: 'succeeded' | FailureClass, seconds: number): void;
  tokensUsed(model: string, usage: TokenUsage): void;
}
```

The `Logger` from `src/observability/logger.ts` is structurally compatible with
`WorkerLogger`; the entrypoint passes it directly.

### 3.2 `tools.ts` (structural copy of the core shape)

```ts
export interface WorkerToolDefinition { name: string; description: string; inputSchema: Record<string, unknown>; }
export interface WorkerToolCatalog {
  list(): readonly WorkerToolDefinition[];
  call(name: string, args: unknown): Promise<string>;
}
```

Same shape as `ToolCatalog` / `ToolDefinition` in `src/core/ports/index.ts`
(copy `ToolDefinition` field types from there if they differ from the line
above). The MCP adapter in `src/adapters/tools/mcp/` must satisfy both by
structural typing.

### 3.3 `llm.ts`

```ts
export type LlmRole = 'system' | 'user' | 'assistant';
export interface LlmMessage { role: LlmRole; content: string; }

export type LlmOutputSpec =
  | { type: 'text' }
  | { type: 'json'; schemaName: string; schema?: Record<string, unknown> };

export interface LlmTask {
  model: string;
  messages: LlmMessage[];
  output: LlmOutputSpec;
  signal: AbortSignal;       // aborted at the command deadline
  deadlineAt: Date;
  workspaceDir?: string;     // only passed when capabilities.workspace is true
  tools?: WorkerToolCatalog; // only passed when capabilities.tools is true
}

export interface LlmCapabilities { workspace: boolean; jsonSchema: boolean; tools: boolean; }
export interface LlmOutcome { text: string; usage?: TokenUsage; }

export interface LlmRunner {
  readonly name: string;       // 'openai' | 'anthropic' | 'cursor' | 'opencode'
  readonly version: string;    // SDK package version string, e.g. '7.74.1'
  readonly capabilities: LlmCapabilities;
  run(task: LlmTask): Promise<LlmOutcome>;
  close?(): Promise<void>;
}

export type LlmErrorCode =
  | 'auth' | 'model' | 'network' | 'timeout' | 'rate-limit' | 'output' | 'refused' | 'truncated' | 'aborted' | 'internal';

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;
  constructor(code: LlmErrorCode, message: string, options?: { status?: number; cause?: unknown }); // name = 'LlmError'
}
```

Adapters return raw model text. Parsing JSON and validating it is the
handler's job, so every adapter behaves the same.

### 3.4 `workspace.ts`

```ts
export interface OpenWorkspaceInput { target: TargetRef; repo: RepoRef; signal: AbortSignal; }

export interface RepoWorkspace {
  readonly dir: string;        // absolute path of the checkout (HEAD detached at headSha)
  readonly headSha: string;
  diff(): Promise<string>;     // unified diff baseSha..headSha, cached after the first call
  readRules(): Promise<string>; // '' or the legacy rules tail (starts with '\n\n')
  dispose(): Promise<void>;    // idempotent; removes dir
}

export interface WorkspaceProvider {
  open(input: OpenWorkspaceInput): Promise<RepoWorkspace>;
  sweep(): Promise<number>;    // removes stale workspaces, returns count
}

export type WorkspaceErrorCode = 'missing-sha' | 'checkout' | 'aborted';
export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;
  constructor(code: WorkspaceErrorCode, message: string, options?: { cause?: unknown }); // name = 'WorkspaceError'
}
```

### 3.5 `prompts.ts`

```ts
export type PromptName = 'review' | 'assistant';
export interface PromptTemplate { name: PromptName; body: string; revision: string; } // revision e.g. 'review.v4@a1b2c3d4'
export interface ProfileGuidance { name: string; body: string; revision: string; }    // revision = profileVersionTag output
export interface PromptCatalog {
  template(name: PromptName): PromptTemplate;
  profileGuidance(name: string | undefined): ProfileGuidance | undefined;
}
```

### 3.6 `transport.ts`

```ts
export interface CommandDelivery {
  readonly body: Buffer;
  readonly redelivered: boolean;
  ack(): Promise<void>;
  reject(): Promise<void>;   // nack, requeue=false → dead-letter queue
  release(): Promise<void>;  // nack, requeue=true
}
export interface CommandSource {
  take(signal: AbortSignal): Promise<CommandDelivery | undefined>; // undefined only when signal aborted
  close(): Promise<void>;
}
export class ResultPublishError extends Error {
  readonly status: 'unroutable' | 'failed' | 'unavailable';
  constructor(status: 'unroutable' | 'failed' | 'unavailable', message: string); // name = 'ResultPublishError'
}
export interface ResultSink {
  publish(result: WorkerResult): Promise<void>; // resolves only after a broker confirm; otherwise throws ResultPublishError
  close(): Promise<void>;
}
```

---

## 4. Worker runtime — `src/worker/runtime/`

Files: `handler.ts`, `registry.ts`, `classify-failure.ts`, `execute.ts`,
`worker-loop.ts`, `in-memory-transport.ts` (test helper, exported), `index.ts`.

```ts
// handler.ts
export interface HandlerContext<C extends WorkerCommand> {
  command: C;
  workspace: RepoWorkspace | undefined;   // defined iff handler.needsWorkspace
  llm: LlmRunner;
  prompts: PromptCatalog;
  tools: WorkerToolCatalog | undefined;
  signal: AbortSignal;                    // deadline signal
  deadlineAt: Date;
  logger: WorkerLogger;
  clock: WorkerClock;
}
export interface HandlerOutput<O> { output: O; degradations: string[]; usage?: TokenUsage; promptRevision: string; }
export interface KindHandler<K extends WorkerKind> {
  readonly kind: K;
  readonly needsWorkspace: boolean;
  handle(ctx: HandlerContext<CommandByKind[K]>): Promise<HandlerOutput<OutputByKind[K]>>;
}
export class HandlerFailure extends Error {
  readonly failure: WorkerFailure;
  constructor(failure: WorkerFailure, options?: { cause?: unknown });  // message = failure.message; name = 'HandlerFailure'
}

// registry.ts
export type HandlerRegistry = { readonly [K in WorkerKind]?: KindHandler<K> };
export function createRegistry(handlers: readonly KindHandler<WorkerKind>[]): HandlerRegistry; // throws Error('Duplicate handler for kind "<k>"')
export function handlerFor<K extends WorkerKind>(registry: HandlerRegistry, kind: K): KindHandler<K> | undefined;

// classify-failure.ts
export const FAILURE_MESSAGE_MAX = 400;
export function redactMessage(message: string): string;
export function classifyError(error: unknown, context: { deadlineExpired: boolean }): WorkerFailure;
export function classifyUnavailableMessage(message: string): 'auth' | 'model' | 'network' | 'output'; // port of core classifyUnavailableError

// execute.ts
export interface ExecuteDeps {
  registry: HandlerRegistry;
  workspaces: WorkspaceProvider;
  llm: LlmRunner;
  prompts: PromptCatalog;
  tools?: WorkerToolCatalog;
  clock: WorkerClock;
  logger: WorkerLogger;
  metrics?: WorkerMetrics;
  workerId: string;
  allowedModels: readonly string[];       // empty = any model
}
export async function executeCommand(command: WorkerCommand, deps: ExecuteDeps): Promise<WorkerResult>; // never throws

// worker-loop.ts
export interface WorkerLoopOptions {
  source: CommandSource;
  sink: ResultSink;
  execute: (command: WorkerCommand) => Promise<WorkerResult>;
  concurrency: number;                    // >= 1
  signal: AbortSignal;                    // shutdown: stop taking new deliveries
  logger: WorkerLogger;
  clock: WorkerClock;
  workerId: string;
  releaseDelayMs?: number;                // default 1000
}
export async function runWorkerLoop(options: WorkerLoopOptions): Promise<void>; // resolves after signal aborted and in-flight drained
export function invalidCommandResult(header: CommandHeader, error: ContractError, workerId: string, now: Date): WorkerResult;

// in-memory-transport.ts
export class InMemoryCommandSource implements CommandSource {
  push(body: Buffer, options?: { redelivered?: boolean }): void;
  readonly acked: Buffer[];
  readonly rejected: Buffer[];
  readonly released: Buffer[];
}
export class InMemoryResultSink implements ResultSink {
  readonly published: WorkerResult[];
  failNext(status: 'unroutable' | 'failed' | 'unavailable'): void;
}
```

---

## 5. Worker handlers — `src/worker/handlers/`, `src/worker/shared/`

```ts
// shared/render-template.ts
export const NO_PROFILE_GUIDANCE: string;   // copy the constant value from src/adapters/engine/render-prompt.ts
export interface PromptMrView {      // legacy ReviewContext minus `diff`, with job.mrIid/job.headSha flattened
  mrIid: number; headSha: string; title: string; description: string;
  sourceBranch: string; targetBranch: string; changedFiles: ChangedFile[]; ci?: CiContext;
}
export function promptMrView(command: WorkerCommand, ci: CiContext | undefined): PromptMrView; // from target + mr + repo branches
export function renderTemplate(template: string, values: Readonly<Record<string, string>>): string; // /\{\{\s*([\w.]+)\s*\}\}/g, unknown key → '' (legacy applySubstitutions)
export function mrValues(mr: PromptMrView, ignoredGlobs: readonly string[], profileGuidance: string): Record<string, string>;
export function formatThread(thread: readonly ThreadMessage[]): string;  // same text as legacy chat.thread rendering
export function stripWrappingFence(text: string): string;                // copy from openai-chat-engine.ts
export function sumUsage(a: TokenUsage | undefined, b: TokenUsage | undefined): TokenUsage | undefined;
export function guidanceRevision(profile: ProfileGuidance | undefined, template: PromptTemplate): string; // [profile.revision, template.revision].filter(Boolean).join('+')

// shared/system-prompts.ts — copy the four strings verbatim from openai-chat-engine.ts
export const REVIEW_SYSTEM: string;
export const REVIEW_SYSTEM_TOOLS: string;
export const ASSISTANT_SYSTEM: string;
export const ASSISTANT_SYSTEM_TOOLS: string;

// handlers/review/
export interface ReviewUnitContext extends PromptMrView { diff: string; }   // worker-local copy of legacy ReviewContext
export interface ReviewUnit { id: string; context: ReviewUnitContext; }
export interface FileDiffSection { path: string; content: string; }          // legacy shape
export function estimateContentSize(content: string, estimate: 'bytes' | 'tokenizer'): number;
export function parseDiffSections(diff: string): FileDiffSection[];
export function partitionReview(context: ReviewUnitContext, options: { ignoredGlobs: readonly string[]; contextBudget: ContextBudget }): ReviewUnit[];
export interface AggregateOptions { results: ReviewResult[]; skippedUnitIds?: string[]; skippedContentNotes?: string[]; } // copy legacy verbatim
export function aggregateResults(options: AggregateOptions): ReviewResult;
// normalize.ts: copy src/core/normalize/normalize.ts verbatim (DEFAULT_MAX_FINDINGS, NormalizedFinding,
// NormalizeDropped, NormalizeResult, NormalizeOptions, normalizeFindings); only the import of
// findingFingerprint changes to the worker-local copy below.
export function findingFingerprint(finding: Finding): string;             // fingerprint.ts, copy of core/idempotency
export function validateFindings(input: unknown): ReviewResult;            // copy; throws Error on invalid
export function orderFindings(findings: Finding[]): Finding[];             // order.ts, copy (also SEVERITY_RANK, orderByFinding)
export function parseReviewText(text: string): ReviewResult;               // copy from openai-chat-engine.ts
export function renderReviewPrompt(template: string, unit: ReviewUnitContext, ignoredGlobs: readonly string[], profileGuidance: string): string;
export const EMPTY_REVIEW_SUMMARY = 'No reviewable changes (all files ignored or empty diff).';
export const REVIEW_ATTEMPTS = 2;
export function createReviewHandler(): KindHandler<'review'>;

// shared/ci-text.ts (moved out of review/prompt.ts in plan 05-02)
export function ciStatusText(ci: CiContext | undefined): string;
export function ciFailuresText(ci: CiContext | undefined): string;

// handlers/assistant-prompt.ts
export interface AssistantPromptInput { chatKind: 'rewrite-description' | 'thread' | 'root'; userMessage: string; thread: readonly ThreadMessage[]; }
export function renderAssistantPrompt(template: string, view: PromptMrView, input: AssistantPromptInput, ignoredGlobs: readonly string[], profileGuidance: string): string;
export async function runAssistant(ctx: HandlerContext<DescribeCommand | ReplyCommand>, input: AssistantPromptInput, extraTail: string): Promise<{ text: string; usage?: TokenUsage; promptRevision: string }>;

// handlers/describe/
export function createDescribeHandler(): KindHandler<'describe'>;
export function unwrapDescription(text: string): string; // copy from src/core/assistant/handle-note.ts

// handlers/reply/
export function createReplyHandler(): KindHandler<'reply'>;
export function formatCiSection(ci: CiContext | undefined): string;      // '' when undefined
```

Exact copies keep the legacy helper signatures where they differ from the
sketch above (for example if legacy `parseDiffSections` returns a different
field name). The **plan task** that copies a module says which one wins.

---

## 6. Adapters

### 6.1 `src/adapters/queue/rabbit/` (worker + core sides)

```ts
// worker-topology.ts
export interface WorkerTopologyNames {
  commandExchange: string;   // `${prefix}.worker.commands`  (direct, durable)
  resultExchange: string;    // `${prefix}.worker.results`   (direct, durable)
  deadExchange: string;      // `${prefix}.worker.dlx`       (fanout, durable)
  deadQueue: string;         // `${prefix}.worker.dead`      (durable)
  resultQueue: string;       // `${prefix}.core.results`     (durable, bound with routing key RESULT_ROUTING_KEY)
  routeQueue(route: string): string; // `${prefix}.worker.route.${route}` (durable, x-dead-letter-exchange = deadExchange, bound with routing key = route)
}
export const RESULT_ROUTING_KEY = 'result';
export function workerTopologyNames(prefix: string): WorkerTopologyNames;
export interface TopologyChannel {
  assertExchange(name: string, type: 'direct' | 'fanout', options: { durable: boolean }): Promise<unknown>;
  assertQueue(name: string, options: { durable: boolean; arguments?: Record<string, unknown> }): Promise<unknown>;
  bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown>;
}
export async function assertWorkerTopology(channel: TopologyChannel, names: WorkerTopologyNames, routes: readonly string[]): Promise<void>;

// confirm-publish.ts
export type ConfirmStatus = 'confirmed' | 'unroutable' | 'failed' | 'unavailable';
export interface ExchangeConfirmChannel {
  publish(exchange: string, routingKey: string, content: Buffer, options: { persistent: boolean; mandatory: boolean; messageId: string; contentType: string }): boolean;
  waitForConfirms(): Promise<void>;
  once(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
  removeListener(event: 'return' | 'drain', listener: (...args: unknown[]) => void): void;
}
// Port of publishMandatory (typed-confirm-publish.ts) to exchange publishing. Callers serialize publishes
// on one channel (a `return` event cannot be attributed to a message when publishes overlap).
export async function publishConfirmed(channel: ExchangeConfirmChannel, message: { exchange: string; routingKey: string; body: Buffer; messageId: string }): Promise<ConfirmStatus>;

// worker-command-consumer.ts
export interface GetChannel {
  get(queue: string, options: { noAck: false }): Promise<false | { content: Buffer; fields: { redelivered: boolean } }>;
  ack(message: unknown): void;
  nack(message: unknown, allUpTo: boolean, requeue: boolean): void;
  close(): Promise<void>;
}
export class RabbitCommandSource implements CommandSource {
  constructor(options: { channel: GetChannel; queue: string; pollMs?: number }); // pollMs default 200
}

// worker-result-publisher.ts
export class RabbitResultSink implements ResultSink {
  constructor(options: { channel: ExchangeConfirmChannel & { close(): Promise<void> }; names: WorkerTopologyNames });
}

// core side (Phase 6)
export class RabbitCommandPublisher {          // worker-command-publisher.ts
  constructor(options: { channel: ExchangeConfirmChannel & { close(): Promise<void> }; names: WorkerTopologyNames });
  publish(command: WorkerCommand): Promise<ConfirmStatus>;   // routing key = command.route, messageId = command.commandId
  close(): Promise<void>;
}
export class RabbitResultSource {              // worker-result-consumer.ts
  constructor(options: { channel: GetChannel; queue: string; pollMs?: number });
  take(signal: AbortSignal): Promise<{ body: Buffer; ack(): Promise<void>; release(): Promise<void>; reject(): Promise<void> } | undefined>;
  close(): Promise<void>;
}
```

### 6.2 `src/adapters/llm/`

```ts
// shared by all adapters: src/adapters/llm/secret.ts
export interface SecretSource { read(): string; }                // throws Error('<name> is empty') when the value is blank
export function envSecret(name: string, env?: NodeJS.ProcessEnv): SecretSource;   // reads env[name] on every call
export function fileSecret(path: string, label: string): SecretSource;             // readFileSync(path,'utf8').trim() on every call
export function secretFromEnv(name: string, env?: NodeJS.ProcessEnv): SecretSource; // `${name}_FILE` wins over `${name}`; throws ConfigError-like Error when neither is set

// src/adapters/llm/redact.ts
export function redactSecrets(text: string, secrets: readonly string[]): string;  // replaces every non-empty secret with '***'

// src/adapters/llm/openai/
export type OpenAiProfile = 'generic' | 'deepseek';
export interface OpenAiRunnerOptions {
  baseUrl: string;
  apiKey: SecretSource;
  profile: OpenAiProfile;
  fetch?: typeof fetch;                    // injected in tests; passed to the OpenAI client
}
export function createOpenAiRunner(options: OpenAiRunnerOptions): LlmRunner;   // name 'openai'
export const DEEPSEEK_MODELS: readonly string[];   // ['deepseek-flash', 'deepseek-v4-pro'] — copy from deepseek-direct.ts
export const DEEPSEEK_MAX_TOKENS = 65_536;
export const MAX_TOOL_ROUNDS = 8;
export const TOOL_RESULT_MAX = 32 * 1024;

// src/adapters/llm/contract/
export type ContractScenario =
  | 'text-ok' | 'json-ok' | 'usage' | 'auth-401' | 'rate-limit-429' | 'server-500'
  | 'deadline' | 'pre-aborted' | 'secret-in-error';
export interface ScenarioSetup { runner: LlmRunner; secret: string; requestCount(): number; }
export interface ContractDriver { setup(scenario: ContractScenario): Promise<ScenarioSetup>; teardown?(): Promise<void>; }
export function runLlmContractSuite(adapterName: string, driver: ContractDriver): void; // registers node:test cases
```

Phase 8 — `src/adapters/llm/cursor/` (`@cursor/sdk` 1.6.0, import from the package root only; details in 08-01 / 08-02 `<interfaces>`):

```ts
// checkout-fs.ts
export const CHECKOUT_FS_MAX_FILE_BYTES = 1_048_576;
export function createCheckoutFs(rootDir: string, options?: { maxFileBytes?: number }): FileSystem; // read-only; write/delete → ReadOnlyMountError
// cursor-runner.ts
export interface CursorRunHandle { wait(): Promise<RunResult>; cancel(): Promise<void>; }
export interface CursorAgentHandle { send(message: string, options: SendOptions): Promise<CursorRunHandle>; close(): void; }
export type CursorAgentFactory = (options: AgentOptions) => Promise<CursorAgentHandle>;
export interface CursorRunnerOptions {
  apiKey: SecretSource;
  stateRoot: string;                    // per-run SDK state dirs; wiped once before the first run
  createAgent?: CursorAgentFactory;     // default: (options) => Agent.create(options)
  disposeStores?: () => Promise<void>;  // default: () => Agent.disposeLocalStores()
  maxFileBytes?: number;                // passed to createCheckoutFs; default CHECKOUT_FS_MAX_FILE_BYTES
}
export const CURSOR_READ_TOOLS: readonly string[];  // ['read', 'grep', 'glob', 'ls']
export function createCursorRunner(options: CursorRunnerOptions): LlmRunner;   // name 'cursor', capabilities { workspace: true, jsonSchema: true, tools: false }
// errors.ts
export type CursorStopReason = 'aborted' | 'timeout';
export function toCursorLlmError(error: unknown, context: { secret: string; stopReason: CursorStopReason | undefined }): LlmError;
export function runErrorToLlmError(error: RunError | undefined, secret: string): LlmError;
```

Phase 9 — `src/adapters/llm/anthropic/` (`@anthropic-ai/sdk` 1.21.0; details in 09-01 `<interfaces>`):

```ts
export interface AnthropicRunnerOptions { apiKey: SecretSource; baseUrl?: string; fetch?: typeof fetch; }
export const ANTHROPIC_DEFAULT_BASE_URL = 'https://api.anthropic.com';
export const ANTHROPIC_MAX_TOKENS = 32_000;
export function createAnthropicRunner(options: AnthropicRunnerOptions): LlmRunner;   // name 'anthropic'
// errors.ts
export class KeyReadError extends Error {}   // name = 'KeyReadError'
export function toLlmError(error: unknown, context: { secret: string; aborted: boolean }): LlmError;
```

Phase 10 — `src/adapters/llm/opencode/` (`@opencode/sdk` 2.5.1, loaded only by `createSdkHost` via dynamic import; the host port
`OpenCodeHost`, `OPENCODE_PERMISSIONS`, prompt and error helpers are listed in 10-01 `<interfaces>` and are canonical there):

```ts
export interface OpenCodeRunnerOptions {
  provider: string;                 // WORKER_OPENCODE_PROVIDER: model.providerID and credential integrationID
  apiKey: SecretSource;
  createHost?: OpenCodeHostFactory; // default createSdkHost
  scratchRoot?: string;             // default os.tmpdir()
}
export function createOpenCodeRunner(options: OpenCodeRunnerOptions): LlmRunner;   // name 'opencode', capabilities { workspace: true, jsonSchema: false, tools: false }
```

### 6.3 `src/adapters/workspace/git/`

```ts
export type GitRunner = (args: readonly string[], options: { cwd?: string; env: NodeJS.ProcessEnv; signal: AbortSignal }) => Promise<{ code: number; stdout: string; stderr: string }>;
export const GIT_ENV_ALLOWLIST: readonly string[];  // ['PATH', 'HOME', 'LANG', 'LC_ALL', 'TMPDIR', 'TEMP', 'TMP', 'SYSTEMROOT', 'USERPROFILE', 'HTTPS_PROXY', 'HTTP_PROXY', 'NO_PROXY']
export function gitEnv(base: NodeJS.ProcessEnv, credential: { username: string; token: string } | undefined): NodeJS.ProcessEnv;
export interface GitWorkspaceOptions {
  root: string;
  mode: 'fresh' | 'mirror';
  mirrorCacheDir?: string;               // required when mode = 'mirror'
  credential: { username: string; token: SecretSource };
  runGit?: GitRunner;                    // default spawns `git`
  now?: () => Date;
  ttlMs?: number;                        // sweep threshold, default 6 h
}
export class GitWorkspaceProvider implements WorkspaceProvider { constructor(options: GitWorkspaceOptions); }
export function buildWorkspaceDirName(options: { projectId: string; mrIid: number; now: Date }): string;  // copy of src/core/context/workspace.ts
export function mirrorKey(repoUrl: string): string;                                                       // copy of src/core/context/mirror-checkout.ts
export function gcWorkspaces(options: { rootDir: string; ttlMs: number; now: Date; fs: WorkspaceGcFs }): Promise<string[]>; // copy, plus: skip entries not starting with 'mira-work-'
export async function readRepoRules(dir: string): Promise<string>;                          // port of legacy rulesTail
export const RULES_BUDGET = 48 * 1024;
```

### 6.4 `src/adapters/prompts/fs/`

```ts
// Structural subset of ProfileSet from src/config/profiles.ts (both methods throw ProfileError for an unknown non-empty name).
export interface ProfileLookup { guidanceFor(name: string | undefined): string | undefined; versionFor(name: string | undefined): string | undefined; }
export interface FsPromptCatalogOptions { promptsDir: string; profiles: ProfileLookup; }
export const PROMPT_FILES: Readonly<Record<PromptName, { file: string; version: string }>>;
//   review:    { file: 'review.v1.md',    version: 'review.v4' }   (version = legacy PROMPT_VERSION)
//   assistant: { file: 'assistant.v1.md', version: 'assistant.v1' }
export function harnessFingerprint(version: string, body: string): string;  // copy of src/core/operator/fingerprint.ts
export async function loadFsPromptCatalog(options: FsPromptCatalogOptions): Promise<PromptCatalog>; // reads both files once
```

---

## 7. Worker configuration — `src/config/worker.ts`

```ts
export class WorkerConfigError extends Error {}   // name = 'WorkerConfigError'
export type WorkerProvider = 'openai' | 'anthropic' | 'cursor' | 'opencode';
export interface WorkerConfig {
  rabbitUrl: string;
  prefix: string;
  route: string;
  workerId: string;
  concurrency: number;
  workspaceRoot: string;
  checkout: 'fresh' | 'mirror';
  mirrorCacheDir?: string;
  gitUsername: string;
  gitTokenEnv: 'WORKER_GIT_TOKEN';     // resolved via secretFromEnv at wiring time
  provider: WorkerProvider;
  llmBaseUrl?: string;
  llmKeyEnv: 'WORKER_LLM_API_KEY';     // resolved via secretFromEnv at wiring time
  openAiProfile: 'generic' | 'deepseek';
  opencodeProvider?: string;
  allowedModels: string[];
  promptsDir: string;
  profilesDir: string;
  mcpConfigPath?: string;
  healthPort?: number;
}
export const FORBIDDEN_WORKER_ENV: readonly string[]; // ['DATABASE_URL', 'POSTGRES_URL', 'GITLAB_TOKEN', 'LLM_API_KEY']
export function loadWorkerConfig(env?: NodeJS.ProcessEnv): WorkerConfig;  // throws WorkerConfigError
```

| Env var | Required | Default | Rule |
| --- | --- | --- | --- |
| `RABBIT_URL` | yes | — | non-empty |
| `MIRA_QUEUE_PREFIX` | no | `mira` | `/^[a-z][a-z0-9_.-]*$/` |
| `WORKER_ROUTE` | yes | — | `ROUTE_NAME_PATTERN` |
| `WORKER_ID` | no | `${os.hostname()}-${process.pid}` | non-empty |
| `WORKER_CONCURRENCY` | no | `1` | integer 1..16 |
| `WORKSPACE_ROOT` | no | `path.join(os.tmpdir(), 'mira-worker')` | — |
| `MIRA_CHECKOUT` | no | `fresh` | `fresh` or `mirror` |
| `MIRA_CHECKOUT_CACHE_DIR` | when `mirror` | — | — |
| `WORKER_GIT_USERNAME` | no | `oauth2` | non-empty |
| `WORKER_GIT_TOKEN` or `WORKER_GIT_TOKEN_FILE` | one of them | — | checked for presence only |
| `WORKER_PROVIDER` | yes | — | `openai` / `anthropic` / `cursor` / `opencode` |
| `WORKER_LLM_BASE_URL` | when `openai` | anthropic: `ANTHROPIC_DEFAULT_BASE_URL`; cursor / opencode: not used | `http(s)://` URL |
| `WORKER_LLM_API_KEY` or `WORKER_LLM_API_KEY_FILE` | one of them | — | checked for presence only |
| `WORKER_OPENAI_PROFILE` | no | `generic` | `generic` / `deepseek` |
| `WORKER_OPENCODE_PROVIDER` | when `opencode` | — | non-empty |
| `WORKER_MODELS` | no | empty (any) | comma list, trimmed, empty items dropped |
| `WORKER_PROMPTS_DIR` | no | `prompts` | resolved against `process.cwd()` |
| `MIRA_PROFILES_DIR` | no | `profiles` | resolved against `process.cwd()` |
| `MIRA_MCP_CONFIG` | no | — | path |
| `WORKER_HEALTH_PORT` | no | unset (no server) | integer 1..65535 |

Any variable from `FORBIDDEN_WORKER_ENV` with a non-empty value →
`WorkerConfigError('worker must not receive <NAME>')`.

Phase 2 ships `loadWorkerConfig` with **only** the transport rows required
(`RABBIT_URL`, `MIRA_QUEUE_PREFIX`, `WORKER_ROUTE`, `WORKER_ID`,
`WORKER_CONCURRENCY`, `WORKER_HEALTH_PORT`, forbidden check); `WORKER_PROVIDER`
and the rest are added in Phase 3 (plan 03-05) with these exact names.

### 7.1 Child-process env scrub — `src/entrypoints/worker/child-env.ts` (plan 03-05 Task 3)

```ts
export const CHILD_ENV_DENY_PREFIXES: readonly string[]; // ['WORKER_', 'MIRA_', 'RABBIT_']
export const CHILD_ENV_DENY_NAMES: readonly string[];    // ['CURSOR_API_KEY', 'CURSOR_API_KEY_FILE', 'CURSOR_SERVICE_ACCOUNT_KEY', 'GROK_BUILD_API_KEY']
export function scrubProcessEnv(env: NodeJS.ProcessEnv): string[]; // deletes matching keys in place (case-sensitive); returns the removed names sorted
```

`main.ts` takes `const env = { ...process.env }` first, reads all configuration and secrets from `env`, then calls
`scrubProcessEnv(process.env)` right before `runWorkerLoop` and logs `info worker.env_scrubbed { removed }` (names only).
SDKs and git start children that inherit `process.env`; this is the only isolation the worker controls. There is one scrub
module for every provider: Phases 8–10 must not add another one.

---

## 8. Core bridge (Phase 6) — `src/core/dispatch/`, `src/core/orchestrator/`

Lifecycle: Phase 6 adds this section, Phase 7 adds `abandonOpen` and `abandon-commands.ts` (marked below). After the cutover,
core Phase 1 removes `ExecutionMode`, shadow (`ShadowSide`, `CommandMeta.shadow`, `recordShadow`, `shadow.ts`), the abandon code,
and replaces `ReviewExecution` with `ReviewDispatch` (`.planning/workstreams/core/milestones/v1.0-phases/01-remove-inline-model/01-SPEC.md` is
canonical for those changes; update this section in the same commit as core Phase 1).

Core-only types. The worker never sees them.

### 8.1 Ports — `src/core/ports/index.ts` additions

```ts
import type { DiffRefs, PayloadByKind, WorkerCommand, WorkerFailure, WorkerKind } from '../../contracts/worker/index.ts';

export interface VcsReader {
  // existing members unchanged, plus (GitLabReader already implements it):
  getDiffRefs(projectId: string, mrIid: number): Promise<DiffRefs | undefined>;
}

export type ExecutionMode = 'inline' | 'shadow' | 'worker';
export type CommandStatus = 'dispatched' | 'retry-wait' | 'succeeded' | 'failed' | 'stale' | 'expired';

export interface CommandMeta {
  reviewKey?: ReviewKey;          // review only: recorded in StateStore after publication
  trigger?: TriggerKind;          // review only: freshSummary = isExplicitReview(trigger)
  noteId?: number;                // describe/reply
  discussionId?: string;          // describe/reply: where the confirmation / reply is posted
  shadow?: boolean;               // true when dispatched in shadow mode (no publication)
}

export interface ShadowSide { verdict?: string; fingerprints: string[]; textLength?: number; }

export interface CommandRecord {
  commandId: string;
  kind: WorkerKind;
  projectId: string;
  mrIid: number;
  headSha: string;
  attempt: number;
  status: CommandStatus;
  command: WorkerCommand;         // last dispatched command
  meta: CommandMeta;
  deadlineAt: string;
  dueAt?: string;                 // set only in 'retry-wait'
  lastFailure?: WorkerFailure;
  shadowInline?: ShadowSide;
  shadowWorker?: ShadowSide;
  createdAt: string;
  updatedAt: string;
}

export interface CommandLedger {
  insert(command: WorkerCommand, meta: CommandMeta, now: Date): Promise<'inserted' | 'exists'>;
  get(commandId: string): Promise<CommandRecord | undefined>;
  /** Atomic: only from 'dispatched' with the same attempt. True when this call made the transition. */
  finish(commandId: string, attempt: number, status: 'succeeded' | 'failed' | 'stale' | 'expired', failure: WorkerFailure | undefined, now: Date): Promise<boolean>;
  /** Atomic: only from 'dispatched' with the same attempt → 'retry-wait' (attempt unchanged, dueAt set). */
  scheduleRetry(commandId: string, attempt: number, dueAt: Date, failure: WorkerFailure, now: Date): Promise<boolean>;
  /** Rows in 'retry-wait' with dueAt <= now, max `limit`, each moved atomically to 'dispatched' with the rebuilt command (attempt+1). Returns the updated rows. */
  claimDue(now: Date, limit: number, rebuild: (record: CommandRecord) => WorkerCommand): Promise<CommandRecord[]>;
  /** Rows in 'dispatched' whose deadlineAt + graceMs < now, max `limit`. Read-only. */
  overdue(now: Date, graceMs: number, limit: number): Promise<CommandRecord[]>;
  /** Store one side of a shadow comparison; returns both sides after the update. */
  recordShadow(commandId: string, side: 'inline' | 'worker', value: ShadowSide, now: Date): Promise<{ inline?: ShadowSide; worker?: ShadowSide }>;
  /** Phase 7. Atomic per row: 'dispatched' or 'retry-wait' → 'failed' with `failure` (dueAt cleared), oldest createdAt first, max `limit`. Returns the updated rows. */
  abandonOpen(now: Date, failure: WorkerFailure, limit: number): Promise<CommandRecord[]>;
}

export type BusStatus = 'confirmed' | 'unroutable' | 'failed' | 'unavailable';
export interface CommandBus { publish(command: WorkerCommand): Promise<BusStatus>; }
```

### 8.2 Building and dispatching — `src/core/dispatch/`

```ts
// build-command.ts
export const DEFAULT_DEADLINE_MS: Readonly<Record<WorkerKind, number>>; // { review: 900_000, describe: 300_000, reply: 300_000 }
export interface CommandInputs<K extends WorkerKind> {
  kind: K;
  commandId: string;
  attempt: number;
  now: Date;
  deadlineMs: number;
  route: string;
  model: string;
  headSha: string;
  mr: MrContext;                  // VcsReader.getMrContext
  diffRefs: DiffRefs;             // VcsReader.getDiffRefs; diffRefs.headSha === headSha
  httpUrl: string;
  policy: ProjectPolicy;
  maxFindings: number;
  payload: PayloadByKind[K];
}
export function buildCommand<K extends WorkerKind>(input: CommandInputs<K>): CommandByKind[K];
export function policySnapshot(policy: ProjectPolicy, maxFindings: number): PolicySnapshot;
export function reviewCommandId(key: ReviewKey, job: ReviewJob): string;
//   automatic triggers: `review:${projectId}:${mrIid}:${headSha}:${promptVersion}`
//   explicit triggers (isExplicitReview): same + `:${job.enqueuedAt}`
export function noteCommandId(kind: 'describe' | 'reply', projectId: string, mrIid: number, noteId: number | undefined, now: Date): string;
//   `${kind}:${projectId}:${mrIid}:note:${noteId}` or `${kind}:${projectId}:${mrIid}:at:${now.toISOString()}` without a note id
export function retryCommand(previous: WorkerCommand, now: Date, deadlineMs: number): WorkerCommand; // attempt+1, new issuedAt/deadlineAt, rest unchanged

// dispatcher.ts
export interface DispatchRequest<K extends WorkerKind> {
  kind: K;
  commandId: string;
  projectId: string;
  mrIid: number;
  expectedHeadSha?: string;       // review: job.headSha; when set and the MR head differs → 'stale-head'
  policy: ProjectPolicy;
  payload: PayloadByKind[K];
  meta: CommandMeta;
}
export type DispatchOutcome = 'dispatched' | 'duplicate' | 'no-diff-refs' | 'stale-head' | 'bus-unavailable';
export interface DispatcherDeps {
  reader: VcsReader;
  ledger: CommandLedger;
  bus: CommandBus;
  clock: Clock;
  selectRoute: RouteSelector;
  httpUrlFor(projectPath: string): string;   // `${GITLAB_BASE_URL}/${projectPath}.git`, no credentials
  deadlineMs: Readonly<Record<WorkerKind, number>>;
  maxFindings: number;
  logger: CoreLogger;
}
export interface CommandDispatcher { dispatch<K extends WorkerKind>(request: DispatchRequest<K>): Promise<DispatchOutcome>; }
export function createDispatcher(deps: DispatcherDeps): CommandDispatcher;

// route-selection.ts
export type RouteSelector = (projectId: string, policy: ProjectPolicy) => { route: string; model: string };
export function createRouteSelector(input: { document: RoutePolicyDocument | undefined; defaultRoute: string; defaultModel: string | undefined }): RouteSelector;
//   document set:   hint = document.projects[projectId] ?? {}; resolvePinnedRoute(document.catalog, { route: hint.route, model: hint.model ?? policy.model })
//   document unset: { route: defaultRoute, model: policy.model (trimmed, non-empty) ?? defaultModel } — neither → Error(`No model for project "${projectId}": set model in the policy or MIRA_WORKER_DEFAULT_MODEL`)
//   The document comes from parseRouteCatalogYaml(<MIRA_POLICY_CONFIG file text>) at startup (undefined when the file has no route section).

// shadow.ts
export function shadowSideFromReview(result: ReviewResult): ShadowSide;          // { verdict, fingerprints: sorted unique findingFingerprint(f) from core/idempotency }
export function shadowSideFromText(text: string): ShadowSide;                    // { fingerprints: [], textLength: text.length }
export interface ShadowComparison { verdictMatch: boolean; overlap: number; inlineOnly: number; workerOnly: number }
export function compareShadow(inline: ShadowSide, worker: ShadowSide): ShadowComparison;
//   verdictMatch = inline.verdict === worker.verdict; overlap = |I ∩ W|; inlineOnly = |I \ W|; workerOnly = |W \ I| over fingerprint sets

// review-execution.ts — used by the review pipeline
export type ReviewExecutionStep = { next: 'handled' } | { next: 'inline'; shadowCommandId?: string };
export interface ReviewExecution {
  beforeInline(input: { job: ReviewJob; policy: ProjectPolicy; reviewKey: ReviewKey; ci: CiContext | undefined }): Promise<ReviewExecutionStep>;
  afterInline(shadowCommandId: string, result: ReviewResult): Promise<void>;
}
export function createReviewExecution(deps: { modeFor(projectId: string): ExecutionMode; dispatcher: CommandDispatcher; ledger: CommandLedger; logger: CoreLogger; clock: Clock }): ReviewExecution;

// assistant-dispatch.ts — used by handleMrNote
export type AssistantChannel = 'rewrite-description' | 'thread' | 'root';
export type AssistantDispatch = (input: { note: IncomingMrNote; channel: AssistantChannel; thread: AssistantThreadMessage[]; discussionId: string | undefined; policy: ProjectPolicy }) => Promise<'dispatched' | 'inline'>;
export function createAssistantDispatch(deps: { modeFor(projectId: string): ExecutionMode; dispatcher: CommandDispatcher; ledger: CommandLedger; logger: CoreLogger; clock: Clock }): AssistantDispatch;

// CoreLogger (structural, defined in dispatch/types.ts)
export interface CoreLogger { info(m: string, f?: Record<string, unknown>): void; warn(m: string, f?: Record<string, unknown>): void; error(m: string, f?: Record<string, unknown>): void; }
```

### 8.3 Results — `src/core/orchestrator/`

```ts
// handle-result.ts
export const RETRY_BACKOFF_MS: readonly number[];  // [15_000, 60_000] — index = attempt - 1
export const MAX_ATTEMPTS = 3;
export interface ResultHandlerDeps {
  ledger: CommandLedger;
  reader: VcsReader;
  publisher: Publisher;
  store: StateStore;
  writer: Pick<VcsWriter, 'updateMrDescription' | 'addDiscussionNote' | 'createNote'>;
  publishReplies: boolean;        // MIRA_PUBLISHER=gitlab, as for the legacy assistant
  translator: Translator;
  resolvePolicy(projectId: string): ProjectPolicy;
  clock: Clock;
  logger: CoreLogger;
}
export type ResultDisposition =
  | 'published' | 'duplicate' | 'unknown' | 'stale-attempt' | 'stale-head'
  | 'retry-scheduled' | 'failed-published' | 'failed-logged' | 'shadow-recorded';
export interface ResultHandler {
  handle(result: WorkerResult): Promise<ResultDisposition>;
  expire(record: CommandRecord): Promise<ResultDisposition>;   // sweeper: no result before deadline + grace
}
export function createResultHandler(deps: ResultHandlerDeps): ResultHandler;
export function unavailableKindFor(code: FailureCode): UnavailableKind; // auth→auth, model→model, network|timeout|rate-limit|checkout→network, others→output

// result-consumer.ts
export interface ResultDelivery { body: Buffer; ack(): Promise<void>; release(): Promise<void>; }
export interface ResultSource { take(signal: AbortSignal): Promise<ResultDelivery | undefined>; close(): Promise<void>; }
export async function runResultConsumer(options: { source: ResultSource; handler: ResultHandler; signal: AbortSignal; logger: CoreLogger; releaseDelayMs?: number }): Promise<void>;

// command-sweeper.ts
export interface SweeperDeps { ledger: CommandLedger; bus: CommandBus; handler: ResultHandler; clock: Clock; deadlineMs: Readonly<Record<WorkerKind, number>>; graceMs: number; batch: number; logger: CoreLogger; }
export async function sweepOnce(deps: SweeperDeps): Promise<{ redispatched: number; expired: number }>;
export async function runCommandSweeper(deps: SweeperDeps & { intervalMs: number; signal: AbortSignal }): Promise<void>;

// abandon-commands.ts (Phase 7; run at orchestrator startup in inline mode with MIRA_STORE=postgres)
export const ABANDON_FAILURE: WorkerFailure; // { class: 'permanent', code: 'internal', message: 'abandoned: core runs with MIRA_EXECUTION=inline' }
export interface AbandonDeps { ledger: CommandLedger; enqueue(job: ReviewJob): Promise<unknown>; clock: Clock; logger: CoreLogger; batch: number; }
export interface AbandonCounts { reviews: number; notes: number; shadow: number; }
export async function abandonOpenCommands(deps: AbandonDeps): Promise<AbandonCounts>;
```

`src/core/assistant/handle-note.ts` changes: export `DESCRIPTION_UPDATED_REPLY`;
add optional `assistantDispatch?: AssistantDispatch` to `HandleMrNoteDeps`.
`src/core/orchestrator/pipeline.ts` changes: add optional `execution?: ReviewExecution` to `ReviewPipelineDeps`.

### 8.4 Adapters and config

```ts
// src/adapters/store/postgres/command-ledger.ts
export class PostgresCommandLedger implements CommandLedger { constructor(options: { pool: PgPoolLike }); }
// src/core/ports/fakes.ts (next to InMemoryStateStore; core tests use it, production uses Postgres)
export class InMemoryCommandLedger implements CommandLedger {}
// src/core/ports/fakes.ts
export class FakeCommandBus implements CommandBus { published: WorkerCommand[]; status: BusStatus; /* default 'confirmed' */ }
// src/adapters/store/command-ledger-contract.ts (not *.test.ts; called by both ledger tests)
export function runCommandLedgerContract(name: string, makeLedger: () => Promise<CommandLedger>, options?: { idPrefix?: string; globalAbandon?: boolean }): void;
// idPrefix default ''; globalAbandon (Phase 7) default true — false skips the abandonOpen rows (shared database)

// src/config/execution.ts
export interface ExecutionSettings { mode: ExecutionMode; projects: ReadonlySet<string>; defaultRoute: string; defaultModel?: string; sweepMs: number; graceMs: number; }
export function readExecutionSettings(env?: NodeJS.ProcessEnv): ExecutionSettings;  // throws Error on invalid values
export function executionModeFor(settings: ExecutionSettings, projectId: string): ExecutionMode;
```

| Env var | Default | Meaning |
| --- | --- | --- |
| `MIRA_EXECUTION` | `inline` | `inline` / `shadow` / `worker` |
| `MIRA_EXECUTION_PROJECTS` | empty = all projects | comma list of project ids the mode applies to; other projects stay `inline` |
| `MIRA_WORKER_DEFAULT_ROUTE` | `default` | route when the route catalog does not pin one |
| `MIRA_WORKER_DEFAULT_MODEL` | — | model when the policy has no `model`; required when mode ≠ `inline` and any policy lacks a model |
| `MIRA_WORKER_SWEEP_MS` | `5000` | sweeper interval |
| `MIRA_WORKER_GRACE_MS` | `30000` | added to `deadlineAt` before a command counts as lost |

`ROLE` values after Phase 6: `api`, `poller`, `orchestrator`; `worker` is accepted as a
deprecated alias of `orchestrator` (warning `role.deprecated`). The new worker process is started by
`deploy/entrypoint.sh` when `MIRA_PROCESS=worker` (default `core`).
