/**
 * Read-only checkout of a merge request at a pinned SHA, plus the diff and
 * repo rules read from that checkout. Implementations live in `src/adapters/*`.
 */
import type { RepoRef, TargetRef } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';

export interface OpenWorkspaceInput {
  target: TargetRef;
  repo: RepoRef;
  signal: AbortSignal;
}

export interface RepoWorkspace {
  readonly dir: string;
  readonly headSha: string;
  diff(): Promise<string>;
  /** Repository rules tail, cut at maxBytes; 0 returns ''. */
  readRules(maxBytes: number): Promise<string>;
  dispose(): Promise<void>;
}

export interface WorkspaceProvider {
  open(input: OpenWorkspaceInput): Promise<RepoWorkspace>;
  sweep(): Promise<number>;
}

export type WorkspaceErrorCode = 'missing-sha' | 'checkout' | 'aborted';

export class WorkspaceError extends Error {
  readonly code: WorkspaceErrorCode;

  constructor(code: WorkspaceErrorCode, message: string, options?: { cause?: unknown }) {
    const cause = options?.cause;
    super(message, isPresent(cause)
      ? { cause }
      : {});
    this.name = 'WorkspaceError';
    this.code = code;
  }
}
