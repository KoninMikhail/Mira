import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { WorkerKind } from '../../contracts/worker/index.ts';
import { createRegistry } from './create-registry.ts';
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

test('createRegistry rejects two handlers for the same kind', () => {
  assert.throws(
    () => createRegistry([stub('review'), stub('review')]),
    (error: unknown) =>
      error instanceof Error && error.message === 'Duplicate handler for kind "review"',
  );
});
