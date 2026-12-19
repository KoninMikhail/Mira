/**
 * In-memory stand-in for `@cursor/sdk` Agent.create. No network and no timers
 * except the `slow-create` step.
 */
import { setTimeout } from 'node:timers/promises';

import type { AgentOptions, RunResult, SendOptions } from '@cursor/sdk';

import { isPresent } from '../../../shared/lib/guards/index.ts';
import type { CursorAgentFactory } from './cursor-agent-factory.ts';
import type { CursorAgentHandle } from './cursor-agent-handle.ts';
import type { CursorRunHandle } from './cursor-run-handle.ts';
import type { FakeStep } from './fake-step.ts';

export class CursorFake {
  readonly creates: AgentOptions[] = [];
  readonly sends: Array<{ message: string; options: SendOptions }> = [];
  cancels = 0;
  closes = 0;
  private readonly steps: FakeStep[];

  constructor(steps: readonly FakeStep[]) {
    this.steps = [...steps];
  }

  readonly createAgent: CursorAgentFactory = (options) => {
    this.creates.push(options);
    const step = this.steps.shift();
    if (!isPresent(step))
      return Promise.reject(new Error('CursorFake: no step left'));
    if (step.kind === 'create-throws')
      return Promise.reject(step.error);
    if (step.kind === 'slow-create')
      return setTimeout(step.delayMs).then(() => this.agentFor(step));
    return Promise.resolve(this.agentFor(step));
  };

  private agentFor(step: FakeStep): CursorAgentHandle {
    return {
      send: (message, options) => {
        this.sends.push({ message, options });
        if (step.kind === 'send-throws')
          return Promise.reject(step.error);
        const id = `run-${String(this.creates.length)}`;
        return Promise.resolve(this.runFor(id, step));
      },
      close: () => {
        this.closes += 1;
      },
    };
  }

  private runFor(id: string, step: FakeStep): CursorRunHandle {
    let finishHang: ((result: RunResult) => void) | undefined;
    const hanging = new Promise<RunResult>((resolve) => {
      finishHang = resolve;
    });
    return {
      wait: () => {
        if (step.kind === 'wait-throws')
          return Promise.reject(step.error);
        if (step.kind === 'hang')
          return hanging;
        if (step.kind === 'result' || step.kind === 'slow-create')
          return Promise.resolve({ id, ...step.result });
        return Promise.reject(new Error(`CursorFake: cannot wait after ${step.kind}`));
      },
      cancel: () => {
        this.cancels += 1;
        if (isPresent(finishHang))
          finishHang({ id, status: 'cancelled' });
        return Promise.resolve();
      },
    };
  }
}
