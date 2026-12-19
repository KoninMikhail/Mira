/**
 * Builds a worker command from core MR context. The result is validated here
 * so a bad command fails in core, not later in the worker.
 */
import {
  WORKER_SCHEMA_VERSION,
  validateCommand,
  type CommandByKind,
  type DiffRefs,
  type PayloadByKind,
  type WorkerKind,
} from '../../contracts/worker/index.ts';
import type { ProjectPolicy } from '../policy/index.ts';
import type { MrContext } from '../ports/index.ts';
import { policySnapshot } from './policy-snapshot.ts';

export interface CommandInputs<K extends WorkerKind> {
  kind: K;
  commandId: string;
  attempt: number;
  now: Date;
  deadlineMs: number;
  route: string;
  model: string;
  headSha: string;
  mr: MrContext;
  diffRefs: DiffRefs;
  httpUrl: string;
  policy: ProjectPolicy;
  maxFindings: number;
  payload: PayloadByKind[K];
}

export function buildCommand<K extends WorkerKind>(input: CommandInputs<K>): CommandByKind[K] {
  const issuedAt = input.now.toISOString();
  const deadlineAt = new Date(input.now.getTime() + input.deadlineMs).toISOString();
  const command = {
    schemaVersion: WORKER_SCHEMA_VERSION,
    kind: input.kind,
    commandId: input.commandId,
    attempt: input.attempt,
    issuedAt,
    deadlineAt,
    route: input.route,
    model: input.model,
    target: {
      projectId: input.mr.projectId,
      projectPath: input.mr.projectId,
      mrIid: input.mr.mrIid,
      headSha: input.headSha,
    },
    repo: {
      httpUrl: input.httpUrl,
      diffRefs: {
        baseSha: input.diffRefs.baseSha,
        startSha: input.diffRefs.startSha,
        headSha: input.diffRefs.headSha,
      },
      sourceBranch: input.mr.sourceBranch,
      targetBranch: input.mr.targetBranch,
    },
    mr: {
      title: input.mr.title,
      description: input.mr.description,
      changedFiles: input.mr.changedFiles.map((file) => ({ ...file })),
    },
    policy: policySnapshot(input.policy, input.maxFindings),
    payload: input.payload,
  };
  return validateCommand(command) as CommandByKind[K];
}
