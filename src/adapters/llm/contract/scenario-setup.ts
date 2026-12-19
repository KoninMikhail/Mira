import type { LlmRunner } from '../../../worker/ports/llm.ts';

export interface ScenarioSetup {
  runner: LlmRunner;
  secret: string;
  requestCount(): number;
}
