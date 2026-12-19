import { MAX_COMMAND_BYTES } from './constants.ts';
import { encode } from './encode-message.ts';
import type { WorkerCommand } from './types.ts';
import { validateCommand } from './validate-command.ts';

export function encodeCommand(command: WorkerCommand): Buffer {
  return encode(validateCommand(command), MAX_COMMAND_BYTES);
}
