import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { WorkerKind } from '../../contracts/worker/index.ts';
import { createRegistry } from './create-registry.ts';
import { handlerFor } from './handler-for.ts';
import type { KindHandler } from './handler.ts';

function stub(kind: 'review' | 'reply'): KindHandler<WorkerKind> {
  return {
    kind,
    needsWorkspace: false,
    handle() {
      return Promise.reject(new Error('not called'));
    },
  };
}

test('handlerFor returns the handler registered for that kind', () => {
  const reviewStub = stub('review');
  const replyStub = stub('reply');
  const registry = createRegistry([reviewStub, replyStub]);
  assert.equal(handlerFor(registry, 'review'), reviewStub);
  assert.equal(handlerFor(registry, 'describe'), undefined);
});
