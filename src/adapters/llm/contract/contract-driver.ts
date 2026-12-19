import type { ContractScenario } from './contract-scenario.ts';
import type { ScenarioSetup } from './scenario-setup.ts';

export interface ContractDriver {
  setup(scenario: ContractScenario): Promise<ScenarioSetup>;
  teardown?(): Promise<void>;
}
