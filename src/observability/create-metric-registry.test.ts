import assert from 'node:assert/strict';
import { test } from 'node:test';

import { METRIC_NAMES } from './constants.ts';
import { createMetricRegistry } from './create-metric-registry.ts';

void test('createMetricRegistry: counter increments and appears in snapshot', () => {
  const registry = createMetricRegistry();
  const counter = registry.counter(METRIC_NAMES.reviewsTotal, { trigger: 'poll', result: 'ok' });

  counter.inc();
  counter.inc(2);

  const snap = registry.snapshot();
  const entry = snap.counters.find(
    (item) =>
      item.name === METRIC_NAMES.reviewsTotal
      && item.labels['trigger'] === 'poll'
      && item.labels['result'] === 'ok',
  );
  assert.ok(!!entry);
  assert.equal(entry?.value, 3);
});

void test('createMetricRegistry: histogram observe aggregates in snapshot', () => {
  const registry = createMetricRegistry();
  const histogram = registry.histogram(METRIC_NAMES.reviewDurationSeconds);

  histogram.observe(1);
  histogram.observe(2);
  histogram.observe(3);

  const snap = registry.snapshot();
  const entry = snap.histograms.find((item) => item.name === METRIC_NAMES.reviewDurationSeconds);
  assert.ok(!!entry);
  assert.equal(entry?.count, 3);
  assert.equal(entry?.sum, 6);
  assert.equal(entry?.min, 1);
  assert.equal(entry?.max, 3);
});
