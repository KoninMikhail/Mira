import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';

import writeXlsx from 'write-excel-file/node';

import { reportWindows, type ReportWindow } from '../../../core/analytics/report-window.ts';
import type { Dataset, ReportRow } from '../../../core/analytics/types.ts';
import { analyticsDashboard } from './analytics-dashboard.ts';
import { COLUMNS } from './columns.ts';

interface AnalyticsSurface {
  token: string;
  peopleToken: string | undefined;
  projects: string[];
  rows(
    dataset: Dataset,
    windows: ReportWindow[],
    project: string | null,
    at: Date,
  ): Promise<ReportRow[]>;
}

function matches(given: string | undefined, expected: string | undefined): boolean {
  if (!expected || !given)
    return false;
  const a = Buffer.from(given);
  const b = Buffer.from(`Bearer ${expected}`);
  return a.length === b.length && timingSafeEqual(a, b);
}

function csvCell(value: ReportRow[string] | undefined): string {
  let text = String(value ?? '');
  if (typeof value === 'string' && /^(?:\s*[=+\-@]|[\t\r\n])/.test(text))
    text = `'${text}`;
  return `"${text.replaceAll('"', '""')}"`;
}

function matrix(dataset: Dataset, rows: ReportRow[]) {
  const cols = COLUMNS[dataset];
  return [cols, ...rows.map((row) => cols.map((key) => row[key] ?? null))];
}

export async function serveAnalytics(
  req: IncomingMessage,
  res: ServerResponse,
  surface: AnalyticsSurface,
  now: Date,
): Promise<void> {
  const url = new URL(req.url ?? '/', 'http://mira.local');
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  if (req.method !== 'GET') {
    res.writeHead(405, { Allow: 'GET' }).end();
    return;
  }
  if (url.pathname === '/analytics') {
    res
      .writeHead(200, {
        'Content-Type': 'text/html; charset=utf-8',
        'Content-Security-Policy':
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'",
        'Referrer-Policy': 'no-referrer',
      })
      .end(analyticsDashboard);
    return;
  }
  const people = matches(req.headers.authorization, surface.peopleToken);
  if (!people && !matches(req.headers.authorization, surface.token)) {
    res.writeHead(401, { 'WWW-Authenticate': 'Bearer' }).end();
    return;
  }
  const params = url.searchParams;
  const format = params.get('format') ?? 'xlsx';
  const dataset = params.get('dataset') ?? 'trends';
  if (
    !['xlsx', 'csv', 'json'].includes(format)
    || !(
      dataset === 'trends'
      || dataset === 'summary'
      || dataset === 'findings'
      || dataset === 'participants'
    )
  ) {
    res.writeHead(400).end('Unsupported format or dataset');
    return;
  }
  const project = params.get('project');
  if (
    (dataset === 'participants' && !people)
    || (project !== null && !surface.projects.includes(project))
  ) {
    res.writeHead(403).end('Not in key scope');
    return;
  }
  let windows: ReportWindow[];
  try {
    windows = reportWindows(params, now);
  } catch (e) {
    res.writeHead(400).end(e instanceof RangeError
      ? e.message
      : 'Invalid window');
    return;
  }
  try {
    const datasets: Dataset[] =
      format === 'xlsx' && !params.has('dataset')
        ? ['summary', 'trends', 'findings', ...(people
          ? ['participants' as const]
          : [])]
        : [dataset];
    const tables = await Promise.all(
      datasets.map(async (name) => ({
        name,
        rows: await surface.rows(name, windows, project, now),
      })),
    );
    const rows = tables[0]?.rows ?? [];
    if (format === 'json') {
      res
        .writeHead(200, { 'Content-Type': 'application/json' })
        .end(JSON.stringify({ version: 1, as_of: now.toISOString(), rows }));
      return;
    }
    const file =
      format === 'csv'
        ? `\uFEFF${matrix(dataset, rows)
            .map((row) => row.map(csvCell).join(','))
            .join('\r\n')}\r\n`
        : await writeXlsx([
            ...tables.map((t) => ({ sheet: t.name, data: matrix(t.name, t.rows) })),
            {
              sheet: 'Report info',
              data: [
                ['Generated at (UTC)', now.toISOString()],
                ['From', windows[0]?.start_at],
                ['To (exclusive)', windows.at(-1)?.end_at],
                ['no_data', 'Collection had not started. Blank rates have no denominator.'],
                ['partial', 'Calendar period or collection is incomplete.'],
                [
                  'returning_pct',
                  'Exposed authors calling Mira in another MR / all previously auto-reviewed authors (same project).',
                ],
                ['top_caller_pct', 'Largest individual share of human calls in this period.'],
                ['mira_first_pct', 'Manually confirmed Mira-first / (Mira-first + human-first).'],
                [
                  'avg_review_seconds',
                  'First dispatch to live GitLab publication, averaged over timed_reviews.',
                ],
                [
                  'stuck_reviews',
                  'Unfinished review commands older than 15 minutes at period close (now for the live period).',
                ],
                [
                  'became_stuck_reviews',
                  'Review commands that first exceeded 15 minutes during the period, even if they later completed.',
                ],
                [
                  'avg_queue_depth',
                  'Review-job seconds waiting for first intake pickup / observed wall seconds. Includes unfinished waits.',
                ],
                [
                  'avg_queue_wait_seconds',
                  'Mean time to first intake pickup among jobs taken in the period.',
                ],
                [
                  'updated_mrs',
                  'MRs updated within 168 hours of first published finding, before close. Recent cohorts may grow.',
                ],
              ],
            },
          ]).toBuffer();
    res
      .writeHead(200, {
        'Content-Disposition': `attachment; filename="mira-${dataset}.${format}"`,
        'Content-Type':
          format === 'csv'
            ? 'text/csv; charset=utf-8'
            : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      })
      .end(file);
  } catch (e) {
    if (e instanceof RangeError && e.message === 'Report exceeds 50000 rows') {
      res.writeHead(413).end('Select a shorter window or one project (50000 rows per table)');
      return;
    }
    res.writeHead(503).end('Report unavailable');
  }
}
