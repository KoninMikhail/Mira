/** Shared wiring for dispatch tests. Not used at runtime. */
import { createResultHandler, type ResultHandlerDeps } from '../orchestrator/index.ts';
import {
  FakeClock,
  FakeTranslator,
  FakeVcsReader,
  FakeVcsWriter,
  InMemoryCommandLedger,
  InMemoryStateStore,
} from '../ports/fakes/index.ts';
import { CapturingPublisher } from './capturing-publisher.ts';
import { recordingLogger } from './recording-logger.ts';
import { sampleDiffRefs } from './sample-diff-refs.ts';
import { sampleMrContext } from './sample-mr-context.ts';
import { samplePolicy } from './sample-policy.ts';

const UNAVAILABLE_KINDS = ['auth', 'model', 'network', 'output'] as const;

function seedUnavailableCopy(translator: FakeTranslator): void {
  for (const kind of UNAVAILABLE_KINDS) {
    translator.setList('en', 'unavailable', kind, [`Mira is down (${kind}).`]);
    translator.setText('en', 'unavailable', `footer.${kind}`, `Footer ${kind}.`);
  }
  translator.setText('en', 'unavailable', 'technical', 'Detail: {{detail}}');
}

function seedChatopsCopy(translator: FakeTranslator): void {
  translator.setText('en', 'chatops', 'modelFallback', 'the model');
  translator.setText('en', 'chatops', 'errorFooter', 'Tag me again.');
  translator.setList('en', 'chatops', 'done.review', ['Review finished.']);
  translator.setList('en', 'chatops', 'done.rewrite', ['Rewrote the MR description.']);
  for (const kind of ['auth', 'rate-limit', 'model', 'network', 'timeout', 'output', 'generic'])
    translator.setList('en', 'chatops', `error.${kind}`, [`Failed (${kind}).`]);
}

export function resultHarness(overrides?: Partial<ResultHandlerDeps>): {
  deps: ResultHandlerDeps;
  handler: ReturnType<typeof createResultHandler>;
  ledger: InMemoryCommandLedger;
  reader: FakeVcsReader;
  publisher: CapturingPublisher;
  store: InMemoryStateStore;
  writer: FakeVcsWriter;
  translator: FakeTranslator;
  clock: FakeClock;
  logger: ReturnType<typeof recordingLogger>;
} {
  const reader = new FakeVcsReader([sampleMrContext()]);
  reader.diffRefs.set(`group/app\u0000${String(42)}`, sampleDiffRefs());
  const writer = new FakeVcsWriter();
  writer.seedDiscussion('group/app', 42, {
    id: 'd1',
    notes: [],
    resolved: false,
    individualNote: false,
  });
  const translator = new FakeTranslator();
  seedUnavailableCopy(translator);
  seedChatopsCopy(translator);
  const ledger = new InMemoryCommandLedger();
  const publisher = new CapturingPublisher();
  const store = new InMemoryStateStore();
  const clock = new FakeClock();
  const logger = recordingLogger();
  const deps: ResultHandlerDeps = {
    ledger,
    reader,
    publisher,
    store,
    writer,
    publishReplies: true,
    translator,
    resolvePolicy: () => samplePolicy(),
    clock,
    logger,
    ...overrides,
  };
  return {
    deps,
    handler: createResultHandler(deps),
    ledger,
    reader,
    publisher,
    store,
    writer,
    translator,
    clock,
    logger,
  };
}
