import assert from 'node:assert/strict';
import { test } from 'node:test';

import { createLogger } from './logger.ts';

void test('createLogger: emits one JSON line with ts, level, msg, and merged base fields', () => {
  const lines: string[] = [];
  const logger = createLogger({
    sink: (line) => lines.push(line),
    base: { review_id: 'r-9f3', project_id: 42 },
  });

  logger.info('engine.start', { stage: 'engine.start', run_id: 'run-1' });

  assert.equal(lines.length, 1);
  const parsed = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
  assert.equal(parsed['level'], 'info');
  assert.equal(parsed['msg'], 'engine.start');
  assert.equal(parsed['review_id'], 'r-9f3');
  assert.equal(parsed['project_id'], 42);
  assert.equal(parsed['stage'], 'engine.start');
  assert.equal(parsed['run_id'], 'run-1');
  assert.equal(typeof parsed['ts'], 'string');
});

void test('createLogger: child merges fields into every line', () => {
  const lines: string[] = [];
  const root = createLogger({
    sink: (line) => lines.push(line),
    base: { review_id: 'r-child' },
  });
  const child = root.child({ run_id: 'run-child', agent_id: 'agent-1' });

  child.warn('job.retry', { stage: 'job.retry' });

  const parsed = JSON.parse(lines[0] ?? '') as Record<string, unknown>;
  assert.equal(parsed['level'], 'warn');
  assert.equal(parsed['review_id'], 'r-child');
  assert.equal(parsed['run_id'], 'run-child');
  assert.equal(parsed['agent_id'], 'agent-1');
  assert.equal(parsed['stage'], 'job.retry');
});
