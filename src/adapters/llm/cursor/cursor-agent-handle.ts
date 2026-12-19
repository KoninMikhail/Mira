import type { SendOptions } from '@cursor/sdk';

import type { CursorRunHandle } from './cursor-run-handle.ts';

export interface CursorAgentHandle {
  send(message: string, options: SendOptions): Promise<CursorRunHandle>;
  close(): void;
}
