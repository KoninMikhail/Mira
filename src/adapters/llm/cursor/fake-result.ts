import type { RunResult } from '@cursor/sdk';

export type FakeResult = Omit<RunResult, 'id'>;
