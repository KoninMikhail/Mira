/**
 * Model runner used by worker handlers. Adapters return raw model text;
 * handlers parse and validate it. Implementations live in `src/adapters/*`.
 */
import type { TokenUsage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { WorkerToolCatalog } from './tools.ts';

export type LlmRole = 'system' | 'user' | 'assistant';

export interface LlmMessage {
  role: LlmRole;
  content: string;
}

export type LlmOutputSpec =
  | { type: 'text' }
  | { type: 'json'; schemaName: string; schema?: Record<string, unknown> };

export interface LlmTask {
  model: string;
  messages: LlmMessage[];
  output: LlmOutputSpec;
  signal: AbortSignal;
  deadlineAt: Date;
  workspaceDir?: string;
  tools?: WorkerToolCatalog;
  /** Engine options from the harness pack. Absent when the pack sets none. */
  params?: Readonly<Record<string, unknown>>;
  /** Seed HOME directory from the harness pack (CLI engines copy it). */
  homeDir?: string;
}

export interface LlmCapabilities {
  workspace: boolean;
  jsonSchema: boolean;
  tools: boolean;
}

export interface LlmOutcome {
  text: string;
  usage?: TokenUsage;
}

export interface LlmRunner {
  readonly name: string;
  readonly version: string;
  readonly capabilities: LlmCapabilities;
  run(task: LlmTask): Promise<LlmOutcome>;
  close?(): Promise<void>;
  /**
   * Returns a problem description, or undefined when the params are usable. Absent: the engine
   * takes no params.
   */
  validateParams?(params: Readonly<Record<string, unknown>>): string | undefined;
}

export type LlmErrorCode =
  | 'auth'
  | 'model'
  | 'network'
  | 'timeout'
  | 'rate-limit'
  | 'output'
  | 'refused'
  | 'truncated'
  | 'aborted'
  | 'internal';

export class LlmError extends Error {
  readonly code: LlmErrorCode;
  readonly status?: number;

  constructor(code: LlmErrorCode, message: string, options?: { status?: number; cause?: unknown }) {
    const cause = options?.cause;
    super(message, isPresent(cause)
      ? { cause }
      : {});
    this.name = 'LlmError';
    this.code = code;
    const status = options?.status;
    if (isPresent(status))
      this.status = status;
  }
}
