import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CiJob } from '../../ports/index.ts';
import { CI_GRACE_MS, CI_WAIT_TIMEOUT_MS } from '../constants.ts';
import { resolvePresenceKind } from './resolve-presence-kind.ts';

function job(overrides: Partial<CiJob> & Pick<CiJob, 'status'>): CiJob {
  return {
    id: overrides.id ?? 1,
    name: overrides.name ?? 'test',
    status: overrides.status,
    when: overrides.when ?? 'on_success',
    allowFailure: overrides.allowFailure ?? false,
  };
}

void test('resolvePresenceKind: grace treats missing pipelines as wait, then none', () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  assert.equal(
    resolvePresenceKind({ jobs: [], nowMs: t0, enqueuedAtMs: t0, graceMs: CI_GRACE_MS }),
    'wait',
  );
  assert.equal(
    resolvePresenceKind({
      jobs: [],
      nowMs: t0 + CI_GRACE_MS,
      enqueuedAtMs: t0,
      graceMs: CI_GRACE_MS,
    }),
    'none',
  );
});

void test('resolvePresenceKind: stuck required jobs become timeout', () => {
  const t0 = Date.parse('2026-01-01T00:00:00.000Z');
  assert.equal(
    resolvePresenceKind({
      jobs: [job({ status: 'running' })],
      nowMs: t0 + CI_WAIT_TIMEOUT_MS - 1,
      enqueuedAtMs: t0,
    }),
    'wait',
  );
  assert.equal(
    resolvePresenceKind({
      jobs: [job({ status: 'running' })],
      nowMs: t0 + CI_WAIT_TIMEOUT_MS,
      enqueuedAtMs: t0,
    }),
    'timeout',
  );
});
