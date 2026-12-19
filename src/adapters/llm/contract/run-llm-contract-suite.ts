/**
 * Shared adapter contract. Each scenario is one node:test case. The driver
 * arranges the provider; the suite asserts the outcome.
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LlmError, type LlmTask } from '../../../worker/ports/llm.ts';
import type { ContractDriver } from './contract-driver.ts';
import type { ContractScenario } from './contract-scenario.ts';
import type { ScenarioSetup } from './scenario-setup.ts';

type CoversScenarios<T extends readonly ContractScenario[]> =
  Exclude<ContractScenario, T[number]> extends never ? T : never;

const DEADLINE_TIMEOUT_MS = 2_000;
const BASE_DEADLINE_MS = 30_000;

function contractScenarios<const T extends readonly ContractScenario[]>(
  scenarios: CoversScenarios<T>,
): readonly ContractScenario[] {
  return scenarios;
}

const SCENARIOS = contractScenarios([
  'text-ok',
  'json-ok',
  'usage',
  'auth-401',
  'rate-limit-429',
  'server-500',
  'deadline',
  'pre-aborted',
  'secret-in-error',
]);

function task(
  signal: AbortSignal,
  deadlineAt: Date,
  output: LlmTask['output'] = { type: 'text' },
): LlmTask {
  return {
    model: 'contract-model',
    messages: [
      { role: 'system', content: 'sys' },
      { role: 'user', content: 'hi' },
    ],
    output,
    signal,
    deadlineAt,
  };
}

function baseTask(): LlmTask {
  return task(new AbortController().signal, new Date(Date.now() + BASE_DEADLINE_MS));
}

function assertNever(scenario: never): never {
  throw new Error(`unknown contract scenario: ${String(scenario)}`);
}

async function assertText(setup: ScenarioSetup): Promise<void> {
  const outcome = await setup.runner.run(baseTask());
  assert.equal(outcome.text, 'hello');
}

async function assertJson(setup: ScenarioSetup): Promise<void> {
  const outcome = await setup.runner.run(
    task(new AbortController().signal, new Date(Date.now() + BASE_DEADLINE_MS), {
      type: 'json',
      schemaName: 'contract',
    }),
  );
  assert.deepEqual(JSON.parse(outcome.text), { ok: true });
}

async function assertUsage(setup: ScenarioSetup): Promise<void> {
  const outcome = await setup.runner.run(baseTask());
  const usage = outcome.usage;
  assert.ok(usage);
  assert.equal(usage.inputTokens, 11);
  assert.equal(usage.outputTokens, 7);
  assert.equal(usage.totalTokens, 18);
}

async function assertCode(setup: ScenarioSetup, code: LlmError['code']): Promise<void> {
  await assert.rejects(
    () => setup.runner.run(baseTask()),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, code);
      return true;
    },
  );
}

async function assertDeadline(setup: ScenarioSetup): Promise<void> {
  const controller = new AbortController();
  const deadlineAt = new Date(Date.now() + 100);
  const timer = setTimeout(() => {
    controller.abort();
  }, 100);
  try {
    await assert.rejects(
      () => setup.runner.run(task(controller.signal, deadlineAt)),
      (error: unknown) => {
        assert.ok(error instanceof LlmError);
        assert.ok(error.code === 'aborted' || error.code === 'timeout');
        return true;
      },
    );
  } finally {
    clearTimeout(timer);
  }
}

async function assertPreAborted(setup: ScenarioSetup): Promise<void> {
  const controller = new AbortController();
  controller.abort();
  await assert.rejects(
    () => setup.runner.run(task(controller.signal, new Date(Date.now() + BASE_DEADLINE_MS))),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'aborted');
      return true;
    },
  );
  assert.equal(setup.requestCount(), 0);
}

async function assertSecretHidden(setup: ScenarioSetup): Promise<void> {
  await assert.rejects(
    () => setup.runner.run(baseTask()),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message.includes(setup.secret), false);
      return true;
    },
  );
}

function assertScenario(scenario: ContractScenario, setup: ScenarioSetup): Promise<void> {
  switch (scenario) {
    case 'text-ok': {
      return assertText(setup);
    }
    case 'json-ok': {
      return assertJson(setup);
    }
    case 'usage': {
      return assertUsage(setup);
    }
    case 'auth-401': {
      return assertCode(setup, 'auth');
    }
    case 'rate-limit-429': {
      return assertCode(setup, 'rate-limit');
    }
    case 'server-500': {
      return assertCode(setup, 'network');
    }
    case 'deadline': {
      return assertDeadline(setup);
    }
    case 'pre-aborted': {
      return assertPreAborted(setup);
    }
    case 'secret-in-error': {
      return assertSecretHidden(setup);
    }
    default: {
      return assertNever(scenario);
    }
  }
}

export function runLlmContractSuite(adapterName: string, driver: ContractDriver): void {
  for (const scenario of SCENARIOS) {
    const name = `${adapterName} contract: ${scenario}`;
    const run = async (): Promise<void> => {
      const setup = await driver.setup(scenario);
      try {
        await assertScenario(scenario, setup);
      } finally {
        await driver.teardown?.();
      }
    };
    if (scenario === 'deadline')
      test(name, { timeout: DEADLINE_TIMEOUT_MS }, run);
    else
      test(name, run);
  }
}
