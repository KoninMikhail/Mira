import type { TokenUsage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { LlmCapabilities, LlmOutcome, LlmRunner, LlmTask } from '../ports/index.ts';

export type FakeLlmStep = string | Error | ((task: LlmTask) => Promise<LlmOutcome>);

export class FakeLlmRunner implements LlmRunner {
  readonly name = 'fake';
  readonly version = '0.0.0';
  readonly capabilities: LlmCapabilities;
  readonly tasks: LlmTask[] = [];
  readonly #steps: FakeLlmStep[];
  readonly #usage: TokenUsage | undefined;

  constructor(
    steps: FakeLlmStep[],
    options?: { capabilities?: Partial<LlmCapabilities>; usage?: TokenUsage },
  ) {
    this.#steps = [...steps];
    const caps = options?.capabilities;
    this.capabilities = {
      workspace: caps?.workspace ?? false,
      jsonSchema: caps?.jsonSchema ?? false,
      tools: caps?.tools ?? false,
    };
    this.#usage = options?.usage;
  }

  async run(task: LlmTask): Promise<LlmOutcome> {
    this.tasks.push(task);
    const step = this.#steps.shift();
    if (!isPresent(step))
      throw new Error('FakeLlmRunner: no scripted step left');
    if (typeof step === 'string') {
      const outcome: LlmOutcome = { text: step };
      if (isPresent(this.#usage))
        outcome.usage = this.#usage;
      return outcome;
    }
    if (step instanceof Error)
      throw step;
    return step(task);
  }
}
