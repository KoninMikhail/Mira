import type { FakeResult } from './fake-result.ts';

export type FakeStep =
  | { kind: 'result'; result: FakeResult }
  | { kind: 'create-throws'; error: unknown }
  | { kind: 'send-throws'; error: unknown }
  | { kind: 'wait-throws'; error: unknown }
  | { kind: 'hang' }
  | { kind: 'slow-create'; delayMs: number; result: FakeResult };
