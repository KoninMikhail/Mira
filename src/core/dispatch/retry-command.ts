import { validateCommand, type WorkerCommand } from '../../contracts/worker/index.ts';

export function retryCommand(
  previous: WorkerCommand,
  now: Date,
  deadlineMs: number,
): WorkerCommand {
  return validateCommand({
    ...previous,
    attempt: previous.attempt + 1,
    issuedAt: now.toISOString(),
    deadlineAt: new Date(now.getTime() + deadlineMs).toISOString(),
  });
}
