import assert from 'node:assert/strict';
import { test } from 'node:test';

/** Unit tests for deterministic finding order used by publishers. */
import type { Finding } from '../../contracts/worker/index.ts';
import { orderFindings } from './order.ts';

function finding(
  overrides: Partial<Finding> & Pick<Finding, 'severity' | 'category' | 'filePath' | 'message'>,
): Finding {
  const merged: Finding = {
    severity: overrides.severity,
    category: overrides.category,
    filePath: overrides.filePath,
    message: overrides.message,
  };

  if (overrides.lineStart !== undefined)
    merged.lineStart = overrides.lineStart;

  if (overrides.lineEnd !== undefined)
    merged.lineEnd = overrides.lineEnd;

  if (overrides.rationale !== undefined)
    merged.rationale = overrides.rationale;

  if (overrides.suggestion !== undefined)
    merged.suggestion = overrides.suggestion;

  if (overrides.confidence)
    merged.confidence = overrides.confidence;

  return merged;
}

void test('orderFindings: orders findings by severity then path then line', () => {
  const ordered = orderFindings([
    finding({
      severity: 'minor',
      category: 'bug',
      filePath: 'src/z.ts',
      message: 'z',
      lineStart: 1,
    }),
    finding({
      severity: 'major',
      category: 'bug',
      filePath: 'src/m.ts',
      message: 'm-late',
      lineStart: 8,
    }),
    finding({
      severity: 'critical',
      category: 'bug',
      filePath: 'src/b.ts',
      message: 'b',
      lineStart: 1,
    }),
    finding({
      severity: 'critical',
      category: 'bug',
      filePath: 'src/a.ts',
      message: 'a-late',
      lineStart: 9,
    }),
    finding({
      severity: 'major',
      category: 'bug',
      filePath: 'src/m.ts',
      message: 'm-early',
      lineStart: 2,
    }),
    finding({
      severity: 'critical',
      category: 'bug',
      filePath: 'src/a.ts',
      message: 'a',
      lineStart: 5,
    }),
  ]);

  assert.deepEqual(
    ordered.map((item) => `${item.severity}:${item.filePath}:${item.lineStart}`),
    [
      'critical:src/a.ts:5',
      'critical:src/a.ts:9',
      'critical:src/b.ts:1',
      'major:src/m.ts:2',
      'major:src/m.ts:8',
      'minor:src/z.ts:1',
    ],
  );
});
