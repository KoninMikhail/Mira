import {
  WORKER_SCHEMA_VERSION,
  type CommandHeader,
  type ContractError,
  type WorkerResult,
} from '../../contracts/worker/index.ts';
import { redactMessage } from './redact-message.ts';

export function invalidCommandResult(
  header: CommandHeader,
  error: ContractError,
  workerId: string,
  now: Date,
): WorkerResult {
  const iso = now.toISOString();
  const result = {
    schemaVersion: WORKER_SCHEMA_VERSION,
    kind: header.kind,
    commandId: header.commandId,
    attempt: header.attempt,
    route: header.route,
    model: header.model,
    headSha: header.headSha,
    workerId,
    startedAt: iso,
    finishedAt: iso,
    adapter: { name: 'none', version: '0' },
    harnessRevision: '',
    outcome: {
      status: 'failed' as const,
      failure: {
        class: 'invalid-command' as const,
        code: 'invalid' as const,
        message: redactMessage(`${error.message} (path: ${error.path})`),
      },
    },
  };
  // The peeked kind selects which result variant this object is.
  return result as WorkerResult;
}
