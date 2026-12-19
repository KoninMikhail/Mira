import type { RunResult } from '@cursor/sdk';

export interface CursorRunHandle {
  wait(): Promise<RunResult>;
  cancel(): Promise<void>;
}
