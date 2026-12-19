import type { WorkerCommand, WorkerFailure, WorkerKind } from '../../../contracts/worker/index.ts';
import type { CommandMeta } from './command-meta.ts';
import type { CommandStatus } from './command-status.ts';

export interface CommandRecord {
  commandId: string;
  kind: WorkerKind;
  projectId: string;
  mrIid: number;
  headSha: string;
  attempt: number;
  status: CommandStatus;
  /** Last dispatched command. */
  command: WorkerCommand;
  meta: CommandMeta;
  deadlineAt: string;
  /** Set only in 'retry-wait'. */
  dueAt?: string;
  lastFailure?: WorkerFailure;
  createdAt: string;
  updatedAt: string;
}
