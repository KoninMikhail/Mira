/** Shared wiring for dispatch tests. Not used at runtime. */
import {
  FakeClock,
  FakeCommandBus,
  FakeVcsReader,
  InMemoryCommandLedger,
} from '../ports/fakes/index.ts';
import { DEFAULT_DEADLINE_MS } from './constants.ts';
import type { DispatcherDeps } from './dispatcher.ts';
import { recordingLogger } from './recording-logger.ts';
import { createRouteSelector } from './route-selection.ts';
import { sampleDiffRefs } from './sample-diff-refs.ts';
import { sampleMrContext } from './sample-mr-context.ts';

export function dispatchHarness(overrides?: Partial<DispatcherDeps>): {
  deps: DispatcherDeps;
  reader: FakeVcsReader;
  ledger: InMemoryCommandLedger;
  bus: FakeCommandBus;
  clock: FakeClock;
  logger: ReturnType<typeof recordingLogger>;
} {
  const reader = new FakeVcsReader([sampleMrContext()]);
  reader.diffRefs.set(`group/app\u0000${String(42)}`, sampleDiffRefs());
  const ledger = new InMemoryCommandLedger();
  const bus = new FakeCommandBus();
  const clock = new FakeClock();
  const logger = recordingLogger();
  const deps: DispatcherDeps = {
    reader,
    ledger,
    bus,
    clock,
    selectRoute: createRouteSelector({
      document: undefined,
      defaultRoute: 'default',
      defaultModel: 'gpt-test',
    }),
    httpUrlFor: (projectPath) => `https://gitlab.example.com/${projectPath}.git`,
    deadlineMs: DEFAULT_DEADLINE_MS,
    maxFindings: 50,
    logger,
    ...overrides,
  };
  return { deps, reader, ledger, bus, clock, logger };
}
