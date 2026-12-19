/** Unit tests for mapping a parsed MR webhook to a review job. */
import assert from 'node:assert/strict';
import test from 'node:test';

import type { ProjectPolicy } from '../../core/policy/types.ts';
import { mrEventToJob } from './mr-event-to-job.ts';
import { parseWebhookEvent } from './parse-webhook-event.ts';
import type { MrWebhookEvent } from './webhook-event.ts';

const NOW = new Date('2026-06-21T12:00:00.000Z');
const now = (): Date => NOW;

function testPolicy(overrides: Partial<ProjectPolicy['reviewOn']> = {}): ProjectPolicy {
  return {
    reviewOn: {
      open: true,
      ready: true,
      push: false,
      reopen: true,
      manual: true,
      ...overrides,
    },
    strictness: 'balanced',
    ignoredGlobs: [],
    decomposition: { mode: 'single' },
    model: 'cursor-grok-4.6-high-fast',
    locale: 'ru',
  };
}

function mrPayload(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    object_kind: 'merge_request',
    project: { id: 42, path_with_namespace: 'group/app' },
    object_attributes: {
      iid: 7,
      action: 'open',
      state: 'opened',
      work_in_progress: false,
      source_branch: 'feature/x',
      target_branch: 'main',
      title: 'Test MR',
      last_commit: { id: 'sha-open-1' },
    },
    ...overrides,
  };
}

void test('mrEventToJob open non-draft yields open trigger', () => {
  const parsed = parseWebhookEvent('Merge Request Hook', mrPayload());
  assert.ok(parsed && parsed.kind === 'mr');
  const job = mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now);
  assert.deepEqual(job, {
    projectId: 'group/app',
    mrIid: 7,
    headSha: 'sha-open-1',
    trigger: 'open',
    enqueuedAt: NOW.toISOString(),
  });
});

void test('mrEventToJob open draft yields undefined', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'open',
        work_in_progress: true,
        last_commit: { id: 'sha-draft' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  assert.equal(mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now), undefined);
});

void test('mrEventToJob update draft transition yields ready', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'update',
        work_in_progress: false,
        last_commit: { id: 'sha-ready' },
      },
      changes: { draft: { previous: true, current: false } },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  const job = mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now);
  assert.equal(job?.trigger, 'ready');
});

void test('mrEventToJob update with oldrev yields push when enabled', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'update',
        work_in_progress: false,
        oldrev: 'prev-sha',
        last_commit: { id: 'sha-push' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  const job = mrEventToJob(parsed as MrWebhookEvent, testPolicy({ push: true }), now);
  assert.equal(job?.trigger, 'push');
});

void test('mrEventToJob update label-only yields undefined', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'update',
        work_in_progress: false,
        last_commit: { id: 'sha-label' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  assert.equal(mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now), undefined);
});

void test('mrEventToJob reopen yields reopen trigger', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'reopen',
        work_in_progress: false,
        last_commit: { id: 'sha-reopen' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  const job = mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now);
  assert.equal(job?.trigger, 'reopen');
});

void test('mrEventToJob close yields undefined', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'close',
        last_commit: { id: 'sha-close' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  assert.equal(mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now), undefined);
});

void test('mrEventToJob respects reviewOn.push=false', () => {
  const parsed = parseWebhookEvent(
    'Merge Request Hook',
    mrPayload({
      object_attributes: {
        iid: 7,
        action: 'update',
        oldrev: 'prev',
        last_commit: { id: 'sha-no-push' },
      },
    }),
  );
  assert.ok(parsed && parsed.kind === 'mr');
  assert.equal(mrEventToJob(parsed as MrWebhookEvent, testPolicy(), now), undefined);
});
