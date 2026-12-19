/**
 * Streamable HTTP entry for the operator MCP, path `/mcp`.
 *
 * Auth matches `/admin/secrets`. This server is separate from harness-pack MCP tools.
 * `src/entrypoints/api/server.ts` is left untouched when it already has unrelated
 * edits. Dispatch from `handleRequest`, after the admin-secrets branch and before
 * the webhook check:
 *
 * ```ts
 * if (isOperatorMcpPath(url)) {
 *   if (operatorMcp === undefined) {
 *     res.writeHead(404);
 *     res.end();
 *     return;
 *   }
 *   await operatorMcp(req, res);
 *   return;
 * }
 * ```
 *
 * Build `operatorMcp` once in `createWebhookServer` when operator deps are configured:
 * `createOperatorMcpHandler({ adminToken: options.adminToken ?? '', deps })`.
 */
import type { IncomingMessage, ServerResponse } from 'node:http';

import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js';

import type { OperatorMcpDeps } from '../../adapters/operator/mcp/deps.ts';
import { createOperatorMcpServer } from '../../adapters/operator/mcp/server.ts';
import { authorizeAdmin } from './authorize-admin.ts';
import { isOperatorMcpPath } from './is-operator-mcp-path.ts';

export interface OperatorMcpHttpOptions {
  /** Empty string allows only loopback clients (`127.0.0.1`, `::1`). */
  adminToken: string;
  deps: OperatorMcpDeps;
}

/**
 * Node HTTP handler for `/mcp`. Checks admin auth, then hands the request to
 * the SDK stateless Streamable HTTP transport. One fresh server and transport
 * per POST so sessions are not shared with the review model.
 */
export function createOperatorMcpHandler(
  options: OperatorMcpHttpOptions,
): (req: IncomingMessage, res: ServerResponse) => Promise<void> {
  return async (req, res) => {
    if (!isOperatorMcpPath(req.url)) {
      endEmpty(req, res, 404);
      return;
    }

    if (!authorizeAdmin(req, options.adminToken)) {
      endEmpty(req, res, 401);
      return;
    }

    if (req.method !== 'POST') {
      endEmpty(req, res, 405, { allow: 'POST' });
      return;
    }

    const server = createOperatorMcpServer(options.deps);
    // No session id generator: each POST is an independent stateless call.
    const transport = new StreamableHTTPServerTransport({
      enableJsonResponse: true,
    });

    res.on('close', () => {
      void transport.close().catch(() => {});
      void server.close().catch(() => {});
    });

    try {
      await server.connect(transport);
      await transport.handleRequest(req, res);
    } catch {
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json' });
        res.end(
          JSON.stringify({
            jsonrpc: '2.0',
            error: { code: -32603, message: 'Internal server error' },
            id: null,
          }),
        );
      }
    }
  };
}

function endEmpty(
  req: IncomingMessage,
  res: ServerResponse,
  status: number,
  headers?: Record<string, string>,
): void {
  req.resume();

  if (!headers)
    res.writeHead(status);
  else
    res.writeHead(status, headers);

  res.end();
}
