import assert from 'node:assert/strict';
import { test } from 'node:test';

/**
 * The sqlite store re-exports the core finding fingerprint. The parity check
 * lives here so `src/core` does not import an adapter.
 */
import type { Finding } from '../../../contracts/worker/index.ts';
import { findingFingerprint as coreFingerprint } from '../../../core/idempotency/index.ts';
import { findingFingerprint as sqliteFingerprint } from './finding-fingerprint.ts';

void test('sqlite findingFingerprint matches the core implementation', () => {
  const sample: Finding = {
    severity: 'major',
    category: 'security',
    filePath: 'src/auth.ts',
    message: 'missing validation',
  };

  assert.equal(coreFingerprint(sample), sqliteFingerprint(sample));
});
