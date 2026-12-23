import type { IntentDecision, IntentRouting } from './chat-intents.ts';
import type { WorkerSchemaVersion } from './constants.ts';

export type WorkerKind = 'review' | 'describe' | 'reply';

/** What caused a review to be enqueued. See docs/04-architecture/triggers.md. */
export type TriggerKind =
  | 'open'
  | 'ready'
  | 'push'
  | 'reopen'
  | 'chatops'
  | 'poll'
  /** Manual / CLI run (PoC, debugging). */
  | 'manual';

/** A changed file in the MR. */
export interface ChangedFile {
  path: string;
  /** Previous path when renamed. */
  oldPath?: string;
  isBinary: boolean;
  isNew: boolean;
  isDeleted: boolean;
}

/** Required-CI outcome after Mira has stopped waiting (not `wait`). */
export type CiReviewStatus = 'green' | 'red' | 'none' | 'timeout';

/** One failed required CI job, with an optional truncated log. */
export interface CiFailure {
  jobName: string;
  status: string;
  /** Last characters of the job trace; omitted when the log could not be read. */
  excerpt?: string;
}

/** CI snapshot attached to a review. Extra evidence — not a substitute for the diff. */
export interface CiContext {
  status: CiReviewStatus;
  failures: CiFailure[];
}

/** How aggressively findings are surfaced (docs/03-reference/policy-config.md §4.1). */
export type Strictness = 'strict' | 'balanced' | 'lenient';

/** Language of fixed bot comments for one project. Model text follows the prompt. */
export type ReviewLocale = 'ru' | 'en';

/** GitLab project and MR head the worker must review. */
export interface TargetRef {
  /** GitLab id or path, exactly as core uses it today. */
  projectId: string;
  /** `group/sub/project`; today equal to projectId. */
  projectPath: string;
  mrIid: number;
  /** SHA core expects the worker to review. */
  headSha: string;
}

/** SHAs that bound the MR diff. */
export interface DiffRefs {
  baseSha: string;
  startSha: string;
  headSha: string;
}

/** Clone coordinates for a read-only checkout. */
export interface RepoRef {
  /** HTTPS clone URL without credentials. */
  httpUrl: string;
  diffRefs: DiffRefs;
  sourceBranch: string;
  targetBranch: string;
}

/** MR metadata frozen onto a worker command. */
export interface MrSnapshot {
  title: string;
  description: string;
  author?: string;
  changedFiles: ChangedFile[];
}

/** Review policy frozen onto a worker command. */
export interface PolicySnapshot {
  locale: ReviewLocale;
  strictness: Strictness;
  ignoredGlobs: string[];
  /** Core sends DEFAULT_MAX_FINDINGS (50) today. */
  maxFindings: number;
}

/** One message in a Mira conversation. */
export interface ThreadMessage {
  role: 'mira' | 'user';
  author?: string;
  body: string;
}

export type Severity = 'critical' | 'major' | 'minor';

/** Overall MR-level verdict. */
export type Verdict = 'ok' | 'risks' | 'blockers';

/** Classification of a finding. */
export type FindingCategory =
  | 'bug'
  | 'security'
  | 'perf'
  | 'requirements'
  | 'maintainability'
  | 'style';

/** Reviewer confidence in a finding. */
export type Confidence = 'high' | 'medium' | 'low';

/** A single review finding produced by the engine. */
export interface Finding {
  severity: Severity;
  category: FindingCategory;
  /** Path relative to repo root. */
  filePath: string;
  /** Short, direct statement of the issue. */
  message: string;
  /** 1-based first line the finding refers to. */
  lineStart?: number;
  /** 1-based last line the finding refers to. */
  lineEnd?: number;
  /** Why it matters. */
  rationale?: string;
  /** Concrete fix suggestion, when available. */
  suggestion?: string;
  confidence?: Confidence;
}

/** Result of a review run. */
export interface ReviewResult {
  /** Overall MR-level verdict. */
  verdict: Verdict;
  /** Free-form summary suitable for the MR overview comment. */
  summary: string;
  findings: Finding[];
  /** Notes about missing context / skipped analysis. */
  degradations?: string[];
}

export interface ReviewPayload {
  trigger: TriggerKind;
  mode: 'standard' | 'full';
  ci?: CiContext;
}

export interface DescribePayload {
  request: ThreadMessage;
  thread: ThreadMessage[];
}

export interface ReplyPayload {
  routing?: IntentRouting;
  channel: 'thread' | 'root';
  discussionId?: string;
  question: ThreadMessage;
  thread: ThreadMessage[];
  ci?: CiContext;
}

export interface PayloadByKind {
  review: ReviewPayload;
  describe: DescribePayload;
  reply: ReplyPayload;
}

export interface WorkerCommandOf<K extends WorkerKind> {
  schemaVersion: WorkerSchemaVersion;
  kind: K;
  /** Non-empty, at most 200 characters. */
  commandId: string;
  /** Integer greater than or equal to 1. */
  attempt: number;
  /** ISO-8601 UTC timestamp. */
  issuedAt: string;
  /** ISO-8601 UTC timestamp strictly after `issuedAt`. */
  deadlineAt: string;
  /** Matches `ROUTE_NAME_PATTERN`. */
  route: string;
  /** Non-empty model id. */
  model: string;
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

export interface CommandByKind {
  review: ReviewCommand;
  describe: DescribeCommand;
  reply: ReplyCommand;
}

export type FailureClass =
  | 'transient'
  | 'permanent'
  | 'deadline'
  | 'stale-input'
  | 'invalid-command';

export type FailureCode =
  | 'auth'
  | 'model'
  | 'network'
  | 'output'
  | 'checkout'
  | 'timeout'
  | 'rate-limit'
  | 'invalid'
  | 'internal';

/** Failure returned on the wire. `message` is at most 400 characters and already redacted. */
export interface WorkerFailure {
  class: FailureClass;
  code: FailureCode;
  message: string;
}

export interface TokenUsage {
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  cacheReadTokens?: number;
  cacheWriteTokens?: number;
  reasoningTokens?: number;
}

export interface DescribeOutput {
  description: string;
}

export interface ReplyOutput {
  body: string;
  decision?: IntentDecision;
}

export interface OutputByKind {
  review: ReviewResult;
  describe: DescribeOutput;
  reply: ReplyOutput;
}

export type WorkerOutcome<O> =
  | { status: 'succeeded'; output: O; degradations: string[] }
  | { status: 'failed'; failure: WorkerFailure };

export interface AdapterInfo {
  name: string;
  version: string;
}

export interface WorkerResultOf<K extends WorkerKind> {
  schemaVersion: WorkerSchemaVersion;
  kind: K;
  commandId: string;
  attempt: number;
  route: string;
  model: string;
  /** Echo of `command.target.headSha`. Empty only for invalid-command results. */
  headSha: string;
  workerId: string;
  /** ISO-8601 UTC timestamp. */
  startedAt: string;
  /** ISO-8601 UTC timestamp. */
  finishedAt: string;
  /** `{ name: 'none', version: '0' }` when no LLM call happened. */
  adapter: AdapterInfo;
  /** `<pack>@<sha8>` of the worker harness pack; empty when no prompt was rendered. */
  harnessRevision: string;
  usage?: TokenUsage;
  outcome: WorkerOutcome<OutputByKind[K]>;
}

export type ReviewWorkerResult = WorkerResultOf<'review'>;
export type DescribeWorkerResult = WorkerResultOf<'describe'>;
export type ReplyWorkerResult = WorkerResultOf<'reply'>;
export type WorkerResult = ReviewWorkerResult | DescribeWorkerResult | ReplyWorkerResult;

export interface StringOpts {
  nonEmpty?: boolean;
  max?: number;
  pattern?: RegExp;
}

export interface IntOpts {
  min: number;
  max?: number;
}
