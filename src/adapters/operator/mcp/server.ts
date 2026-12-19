/**
 * Operator MCP: review status and policy edits for an administrator.
 * Separate from harness-pack MCP tools. Never calls `ReviewEngine` or `AssistantEngine`.
 */
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';

import type { PolicyConfig } from '../../../core/policy/index.ts';
import type { OperatorMcpDeps } from './deps.ts';
import type { ReviewStatusFilter } from './types.ts';

const LIST_CAP = 100;

const REVIEW_STRINGS = [
  'projectId',
  'headSha',
  'promptVersion',
  'partitionVersion',
  'verdict',
  'summary',
  'createdAt',
] as const;

const FINDING_STRINGS = [
  'projectId',
  'headSha',
  'promptVersion',
  'partitionVersion',
  'filePath',
  'message',
  'severity',
  'category',
  'fingerprint',
] as const;

const IGNORE_STRINGS = ['projectId', 'fingerprint', 'createdAt'] as const;

const optionalText = z.string().min(1).optional();
const optionalLimit = z.number().int().positive().optional();
const optionalIid = z.number().int().positive().optional();

/** Build the operator MCP server. The caller attaches a transport. */
export function createOperatorMcpServer(deps: OperatorMcpDeps): McpServer {
  const server = new McpServer({ name: 'mira-operator', version: '0.0.0' });

  server.registerTool(
    'list_reviews',
    {
      description:
        'List recorded reviews. Does not run a review. Omits diffs and prompts. At most 100 rows.',
      inputSchema: {
        projectId: optionalText.describe('GitLab project path'),
        mrIid: optionalIid.describe('Merge request IID'),
        verdict: optionalText.describe('ok, risks, or blockers'),
        limit: optionalLimit.describe('Max rows, capped at 100'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(() => listRows(deps.status.listReviews(statusFilter(args)), projectReview, args.limit)),
  );

  server.registerTool(
    'get_review',
    {
      description:
        'Read one recorded review by its primary key. Does not include the diff or the prompt sent to the model.',
      inputSchema: {
        projectId: z.string().min(1).describe('GitLab project path'),
        mrIid: z.number().int().positive().describe('Merge request IID'),
        headSha: z.string().min(1).describe('Head SHA'),
        promptVersion: z.string().min(1).describe('Prompt version stored with the review'),
        partitionVersion: z.string().min(1).describe('Partition version stored with the review'),
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(async () => {
        const found = await deps.status.getReview({
          projectId: args.projectId,
          mrIid: args.mrIid,
          headSha: args.headSha,
          promptVersion: args.promptVersion,
          partitionVersion: args.partitionVersion,
        });

        if (found == null)
          return jsonResult({ review: null });

        const record = asRecord(found);

        if (!record)
          return failure('review is not an object');

        const review = asRecord(record['review']);

        if (!review)
          return failure('review is not an object');

        const payload: Record<string, unknown> = { review: projectReview(review) };

        if (Array.isArray(record['findings']))
          payload['findings'] = projectMany(record['findings'], projectFinding);

        return jsonResult(payload);
      }),
  );

  server.registerTool(
    'list_findings',
    {
      description:
        'List stored findings. At most 100. Does not include diff text or the prompt sent to the model.',
      inputSchema: {
        projectId: optionalText,
        mrIid: optionalIid,
        severity: optionalText.describe('critical, major, or minor'),
        category: optionalText,
        limit: optionalLimit,
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(() =>
        listRows(deps.status.listFindings(statusFilter(args)), projectFinding, args.limit),
      ),
  );

  server.registerTool(
    'list_ignores',
    {
      description: 'List muted finding fingerprints. At most 100.',
      inputSchema: {
        projectId: optionalText,
        mrIid: optionalIid,
        limit: optionalLimit,
      },
      annotations: { readOnlyHint: true },
    },
    async (args) =>
      guard(() => listRows(deps.status.listIgnores(statusFilter(args)), projectIgnore, args.limit)),
  );

  server.registerTool(
    'read_policy',
    {
      description: 'Read the current policy document (defaults, projects).',
      annotations: { readOnlyHint: true },
    },
    async () => guard(async () => jsonResult(await deps.editor.readPolicy())),
  );

  server.registerTool(
    'write_policy',
    {
      description:
        'Validate and save the policy document, then apply it in memory. A validation error changes nothing.',
      inputSchema: {
        config: z.unknown().describe('Policy JSON object'),
      },
      annotations: { readOnlyHint: false },
    },
    async (args) => guard(() => writePolicy(deps, args.config)),
  );

  server.registerTool(
    'secrets_status',
    {
      description:
        'Report whether rotatable secrets are set or missing. Never returns secret values.',
      annotations: { readOnlyHint: true },
    },
    async () => guard(async () => jsonResult(presenceOnly(await deps.secrets()))),
  );

  return server;
}

async function writePolicy(deps: OperatorMcpDeps, config: unknown) {
  if (!isPlainObject(config))
    return failure('config must be a JSON object');

  const applied = await deps.editor.writePolicy(config as unknown as PolicyConfig);
  await deps.livePolicy.replace(applied);
  return jsonResult({ ok: true });
}

async function listRows(
  query: readonly unknown[] | Promise<readonly unknown[]>,
  project: (row: Record<string, unknown>) => Record<string, unknown>,
  limit: number | undefined,
) {
  const rows = await query;

  if (!Array.isArray(rows))
    return failure('status query did not return a list');

  const cap = capLimit(limit);
  const projected: Array<Record<string, unknown>> = [];

  for (const row of rows.slice(0, cap)) {
    const record = asRecord(row);

    if (record)
      projected.push(project(record));
  }

  return jsonResult(projected);
}

function statusFilter(args: {
  projectId?: string | undefined;
  mrIid?: number | undefined;
  verdict?: string | undefined;
  severity?: string | undefined;
  category?: string | undefined;
  limit?: number | undefined;
}): ReviewStatusFilter {
  const filter: ReviewStatusFilter = {};
  if (args.projectId !== undefined)
    filter.projectId = args.projectId;
  if (args.mrIid !== undefined)
    filter.mrIid = args.mrIid;
  if (args.verdict !== undefined)
    filter.verdict = args.verdict;
  if (args.severity !== undefined)
    filter.severity = args.severity;
  if (args.category !== undefined)
    filter.category = args.category;
  if (args.limit !== undefined)
    filter.limit = Math.min(args.limit, LIST_CAP);
  return filter;
}

function projectReview(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const key of REVIEW_STRINGS) assignString(out, key, stringField(row, key));

  assignNumber(out, 'mrIid', numberField(row, 'mrIid'));

  if (Array.isArray(row['findings']))
    out['findings'] = projectMany(row['findings'], projectFinding);

  if (Array.isArray(row['ignores']))
    out['ignores'] = projectMany(row['ignores'], projectIgnore);

  return out;
}

function projectFinding(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const key of FINDING_STRINGS) assignString(out, key, stringField(row, key));

  assignNumber(out, 'mrIid', numberField(row, 'mrIid'));
  assignNullableNumber(out, 'lineStart', row['lineStart']);
  assignNullableNumber(out, 'lineEnd', row['lineEnd']);
  return out;
}

function projectIgnore(row: Record<string, unknown>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const key of IGNORE_STRINGS) assignString(out, key, stringField(row, key));

  assignNumber(out, 'mrIid', numberField(row, 'mrIid'));
  return out;
}

function projectMany(
  rows: readonly unknown[],
  project: (row: Record<string, unknown>) => Record<string, unknown>,
): Array<Record<string, unknown>> {
  const out: Array<Record<string, unknown>> = [];

  for (const row of rows.slice(0, LIST_CAP)) {
    const record = asRecord(row);

    if (record)
      out.push(project(record));
  }

  return out;
}

function presenceOnly(raw: unknown): Record<string, 'set' | 'missing'> {
  const record = asRecord(raw);

  if (!record)
    throw new Error('secrets status must be an object');

  const out: Record<string, 'set' | 'missing'> = {};

  for (const [key, value] of Object.entries(record))
    if (value === 'set' || value === 'missing')
      out[key] = value;

  return out;
}

function capLimit(limit: number | undefined): number {
  if (limit === undefined)
    return LIST_CAP;

  return Math.min(limit, LIST_CAP);
}

function assignString(
  target: Record<string, unknown>,
  key: string,
  value: string | undefined,
): void {
  if (value !== undefined)
    target[key] = value;
}

function assignNumber(
  target: Record<string, unknown>,
  key: string,
  value: number | undefined,
): void {
  if (value !== undefined)
    target[key] = value;
}

function assignNullableNumber(target: Record<string, unknown>, key: string, value: unknown): void {
  if (value === null) {
    target[key] = null;
    return;
  }

  if (typeof value === 'number' && Number.isFinite(value))
    target[key] = value;
}

function stringField(row: Record<string, unknown>, key: string): string | undefined {
  const value = row[key];
  return typeof value === 'string'
    ? value
    : undefined;
}

function numberField(row: Record<string, unknown>, key: string): number | undefined {
  const value = row[key];
  return typeof value === 'number' && Number.isFinite(value)
    ? value
    : undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  if (!isPlainObject(value))
    return undefined;

  return value;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function jsonResult(value: unknown) {
  const text = JSON.stringify(value === undefined
    ? null
    : value);

  if (text === undefined)
    return failure('result is not JSON');

  return {
    content: [{ type: 'text' as const, text }],
  };
}

function failure(message: string) {
  return {
    content: [{ type: 'text' as const, text: JSON.stringify({ error: message }) }],
    isError: true as const,
  };
}

async function guard(
  fn: () => Promise<{
    content: Array<{ type: 'text'; text: string }>;
    isError?: true;
  }>,
) {
  try {
    return await fn();
  } catch (err: unknown) {
    const message =
      err instanceof Error && err.message !== ''
        ? err.message
        : 'operator request failed';
    return failure(message);
  }
}
