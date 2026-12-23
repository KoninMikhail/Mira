/** Calendar buckets, clipping, and malformed or unbounded requests. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { reportWindows } from './report-window.ts';

const now = new Date('2026-01-02T18:44:00Z');
const windows = (q: string) => reportWindows(new URLSearchParams(q), now);
void test('presets compare only full ISO weeks or calendar months, across years', () => {
  assert.equal(windows('').length, 12);
  assert.equal(windows('current=1').length, 12);
  assert.equal(windows('current=1').at(-1)?.partial, true);
  assert.equal(windows('').at(-1)?.end_at, '2025-12-29T00:00:00.000Z');
  assert.ok(windows('').every((w) => !w.partial));
  assert.equal(windows('grain=month').length, 6);
  assert.equal(windows('grain=month')[0]?.start_at, '2025-07-01T00:00:00.000Z');
  const clipped = windows('grain=month&from=2025-11-15&to=2026-01-03');
  assert.deepEqual(
    clipped.map((w) => w.partial),
    [true, false, true],
  );
});
void test('windows reject invalid dates, future data, reversed or excessive ranges', () => {
  for (const q of [
    'grain=hour',
    'from=2025-11-01',
    'from=2025-02-29&to=2025-03-01',
    'from=2025-01-01&to=2025-01-01',
    'from=2025-12-03&to=2026-12-02',
    'from=2020-01-01&to=2025-01-01',
  ])
    assert.throws(() => windows(q), RangeError);
});
