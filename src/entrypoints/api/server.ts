import type { IncomingMessage, ServerResponse } from 'node:http';
/**
 * Thin HTTP wiring for the GitLab webhook receiver. Parsing and policy logic
 * live in the sibling webhook modules; this module only handles transport.
 */
import http from 'node:http';

import type { ReviewJob } from '../../core/domain/index.ts';
import type { ProjectPolicy } from '../../core/policy/types.ts';
import type { AdminSecretsSurface } from './admin-secrets-surface.ts';
import { serveAnalytics } from './analytics/serve-analytics.ts';
import { authorizeAdmin } from './authorize-admin.ts';
import { dispatchAdminSecrets } from './dispatch-admin-secrets.ts';
import { isAdminSecretsPath } from './is-admin-secrets-path.ts';
import { isOperatorMcpPath } from './is-operator-mcp-path.ts';
import { mrEventToJob } from './mr-event-to-job.ts';
import { parseWebhookEvent } from './parse-webhook-event.ts';
import { verifyToken } from './verify-token.ts';
import type {
  MrWebhookEvent,
  NoteWebhookEvent,
  PipelineWebhookEvent,
  WebhookEvent,
} from './webhook-event.ts';

export interface WebhookServerLogger {
  info(msg: string, fields?: Record<string, unknown>): void;
  warn(msg: string, fields?: Record<string, unknown>): void;
  error(msg: string, fields?: Record<string, unknown>): void;
}

export interface CreateWebhookServerOptions {
  secret: string;
  analytics?: Parameters<typeof serveAnalytics>[2];
  onPilotWebhook?: (event: WebhookEvent, payload: unknown, eligible: boolean) => Promise<void>;
  policyFor: (projectId: string) => ProjectPolicy;
  enqueue: (job: ReviewJob) => void;
  onNote?: (note: NoteWebhookEvent) => void;
  onReadiness?: (event: PipelineWebhookEvent | MrWebhookEvent) => Promise<void>;
  /** Onboarding membership. `false` drops the event as an orphan; `undefined` accepts it. */
  isMember?: (projectId: string) => boolean | undefined;
  now?: () => Date;
  logger?: WebhookServerLogger;
  /** When set, `/admin/secrets` rotates tokens without a process restart. */
  secrets?: AdminSecretsSurface;
  /** Shared secret for `/admin/secrets` and `/mcp`. Empty = loopback only. */
  adminToken?: string;
  /**
   * Operator MCP (`POST /mcp`). Omitted means the path answers 404.
   * Not part of the review model's tool catalog.
   */
  operatorMcp?: (req: IncomingMessage, res: ServerResponse) => Promise<void>;
}

/** Create a Node HTTP server for `/webhook`, `/healthz`, `/admin/secrets`, and `/mcp`. */
export function createWebhookServer(options: CreateWebhookServerOptions): http.Server {
  const now = options.now ?? ((): Date => new Date());

  return http.createServer((req, res) => {
    void handleRequest(req, res, options, now);
  });
}

async function handleRequest(
  req: IncomingMessage,
  res: ServerResponse,
  options: CreateWebhookServerOptions,
  now: () => Date,
): Promise<void> {
  const { method, url } = req;
  const path = url?.split('?', 1)[0];
  if (options.analytics && (path === '/analytics' || path === '/api/v1/analytics/export')) {
    await serveAnalytics(req, res, options.analytics, now());
    return;
  }

  if (method === 'GET' && url === '/healthz') {
    res.writeHead(200, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok' }));
    return;
  }

  if (isAdminSecretsPath(url)) {
    await handleAdmin(req, res, options, method ?? 'GET', url ?? '');
    return;
  }

  if (isOperatorMcpPath(url)) {
    if (!options.operatorMcp) {
      res.writeHead(404);
      res.end();
      return;
    }

    await options.operatorMcp(req, res);
    return;
  }

  if (method !== 'POST' || url !== '/webhook') {
    res.writeHead(404);
    res.end();
    return;
  }

  const token = req.headers['x-gitlab-token'];
  const tokenValue = Array.isArray(token)
    ? token[0]
    : token;

  if (!verifyToken(tokenValue, options.secret)) {
    res.writeHead(401);
    res.end();
    return;
  }

  let payload: unknown;
  try {
    const body = await readBody(req);
    payload = JSON.parse(body.toString('utf8')) as unknown;
  } catch (err: unknown) {
    options.logger?.warn('webhook.bad_json', {
      error: err instanceof Error
        ? err.message
        : String(err),
    });

    res.writeHead(400);
    res.end();
    return;
  }

  const eventHeader = req.headers['x-gitlab-event'];
  const headerValue = Array.isArray(eventHeader)
    ? eventHeader[0]
    : eventHeader;
  const event = parseWebhookEvent(headerValue, payload);

  if (!event) {
    res.writeHead(204);
    res.end();
    return;
  }

  const orphan = options.isMember?.(event.projectId) === false;

  if (orphan) {
    options.logger?.info('webhook.orphan', { project: event.projectId, kind: event.kind });
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    if (options.onPilotWebhook && event.kind !== 'pipeline') {
      const eligible =
        event.kind === 'mr' && !!mrEventToJob(event, options.policyFor(event.projectId), now);
      await options.onPilotWebhook(event, payload, eligible);
    }
    if (event.kind !== 'note')
      await options.onReadiness?.(event);
  } catch {
    options.logger?.error('webhook.wake_failed', { project: event.projectId });
    res.writeHead(503);
    res.end();
    return;
  }

  if (event.kind === 'mr') {
    const policy = options.policyFor(event.projectId);
    const job = mrEventToJob(event, policy, now);

    if (job)
      options.enqueue(job);

    res.writeHead(202);
    res.end();
    return;
  }

  if (event.kind === 'note')
    options.onNote?.(event);
  res.writeHead(202);
  res.end();
}

async function handleAdmin(
  req: IncomingMessage,
  res: ServerResponse,
  options: CreateWebhookServerOptions,
  method: string,
  url: string,
): Promise<void> {
  if (!options.secrets) {
    res.writeHead(404);
    res.end();
    return;
  }

  if (!authorizeAdmin(req, options.adminToken ?? '')) {
    res.writeHead(401);
    res.end();
    return;
  }

  let rawBody: Buffer | undefined;

  if (method === 'PUT' || method === 'POST')
    rawBody = await readBody(req);

  const result = await dispatchAdminSecrets(method, url, rawBody, options.secrets);

  if (method === 'PUT' || method === 'POST') {
    const updated = result.json?.['updated'];

    options.logger?.info('admin.secrets', {
      method,
      status: result.status,
      ...(Array.isArray(updated)
        ? { updated }
        : {}),
    });
  }

  if (result.json) {
    res.writeHead(result.status, { 'content-type': 'application/json' });
    res.end(JSON.stringify(result.json));
    return;
  }

  res.writeHead(result.status);
  res.end();
}

async function readBody(req: IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  for await (const chunk of req)
    chunks.push(typeof chunk === 'string'
      ? Buffer.from(chunk)
      : chunk);

  return Buffer.concat(chunks);
}
