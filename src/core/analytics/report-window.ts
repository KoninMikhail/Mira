const DAY = 86_400_000;

export interface ReportWindow {
  start_at: string;
  end_at: string;
  partial: boolean;
}

function day(value: string): number {
  const t = Date.parse(`${value}T00:00:00Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(value)
    || !Number.isFinite(t)
    || new Date(t).toISOString().slice(0, 10) !== value
  )
    throw new RangeError('Dates must be valid YYYY-MM-DD values');
  return t;
}

function boundary(t: number, months: boolean, offset: number): number {
  const d = new Date(t);
  if (months)
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + offset, 1);
  return Date.UTC(
    d.getUTCFullYear(),
    d.getUTCMonth(),
    d.getUTCDate() - ((d.getUTCDay() + 6) % 7) + offset * 7,
  );
}

/** Calendar periods in UTC, clipped to [from,to); presets exclude the current period. */
export function reportWindows(params: URLSearchParams, now: Date): ReportWindow[] {
  const grain = params.get('grain') ?? 'week';
  if (grain !== 'week' && grain !== 'month')
    throw new RangeError('grain must be week or month');
  const months = grain === 'month';
  const from = params.get('from');
  const to = params.get('to');
  if ((from === null) !== (to === null))
    throw new RangeError('Supply both from and to');
  const includeCurrent = params.get('current') === '1';
  const count = months
    ? 6
    : 12;
  const start = from === null
    ? boundary(+now, months, Number(includeCurrent) - count)
    : day(from);
  const tomorrow = Math.floor(+now / DAY) * DAY + DAY;
  const defaultEnd = includeCurrent
    ? tomorrow
    : boundary(+now, months, 0);
  const end = to === null
    ? defaultEnd
    : day(to);
  if (start >= end || end - start > 2 * 366 * DAY || end > Math.floor(+now / DAY) * DAY + DAY)
    throw new RangeError('Use a past or current window of at most two years');
  const windows: ReportWindow[] = [];
  for (let t = start; t < end;) {
    const next = boundary(t, months, 1);
    windows.push({
      start_at: new Date(t).toISOString(),
      end_at: new Date(Math.min(next, end)).toISOString(),
      partial: t !== boundary(t, months, 0) || next > end || next > +now,
    });
    t = next;
  }
  return windows;
}
