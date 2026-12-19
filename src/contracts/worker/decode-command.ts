import { MAX_COMMAND_BYTES } from './constants.ts';
import { parse } from './parse-message.ts';
import type { WorkerCommand } from './types.ts';
import { validateCommand } from './validate-command.ts';

export function decodeCommand(bytes: Buffer | string): WorkerCommand {
  return validateCommand(parse(bytes, MAX_COMMAND_BYTES));
}
