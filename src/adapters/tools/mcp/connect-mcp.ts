/**
 * Connect MCP servers declared in a harness pack and expose them as one McpToolCatalog. Stdio
 * children get the SDK default environment plus the pack's env map.
 */
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';

import type {
  McpHttpServerSpec,
  McpServerSpec,
  McpStdioServerSpec,
} from '../../../worker/ports/harness.ts';
import { McpToolCatalog } from './mcp-tool-catalog.ts';
import { truncateToolResult } from './truncate-tool-result.ts';
import type { McpListedTool, McpSession, McpSessionBinding } from './types.ts';

export async function connectMcpServers(
  servers: readonly McpServerSpec[],
): Promise<McpToolCatalog> {
  const bindings: McpSessionBinding[] = [];

  try {
    for (const server of servers) {
      const session = await connectOne(server);
      const binding: McpSessionBinding = { server: server.name, session };

      if (server.tools)
        binding.allow = server.tools;

      bindings.push(binding);
    }

    return await McpToolCatalog.open(bindings);
  } catch (cause) {
    await Promise.all(bindings.map((binding) => binding.session.close().catch(() => {})));
    throw cause;
  }
}

async function connectOne(server: McpServerSpec): Promise<McpSession> {
  const client = new Client({ name: 'mira-review-bot', version: '0.0.0' });

  try {
    await client.connect(transportFor(server));
    return new SdkMcpSession(client);
  } catch (cause) {
    await client.close().catch(() => {});
    const message = cause instanceof Error
      ? cause.message
      : String(cause);
    throw new Error(`MCP server ${server.name} failed to connect: ${message}`);
  }
}

function transportFor(server: McpServerSpec): StdioClientTransport | StreamableHTTPClientTransport {
  if (server.transport === 'stdio')
    return stdioTransport(server);

  return httpTransport(server);
}

function stdioTransport(server: McpStdioServerSpec): StdioClientTransport {
  return new StdioClientTransport({
    command: server.command,
    args: [...server.args],
    env: { ...server.env },
    stderr: 'inherit',
  });
}

function httpTransport(server: McpHttpServerSpec): StreamableHTTPClientTransport {
  return new StreamableHTTPClientTransport(new URL(server.url), {
    requestInit: { headers: { ...server.headers } },
  });
}

class SdkMcpSession implements McpSession {
  readonly #client: Client;

  constructor(client: Client) {
    this.#client = client;
  }

  async listTools(): Promise<readonly McpListedTool[]> {
    const tools: McpListedTool[] = [];
    let cursor: string | undefined;

    do {
      const page = await this.#client.listTools(cursor === undefined
        ? undefined
        : { cursor });

      for (const tool of page.tools) {
        const listed: McpListedTool = { name: tool.name, inputSchema: tool.inputSchema };

        if (tool.description !== undefined)
          listed.description = tool.description;

        tools.push(listed);
      }

      cursor = page.nextCursor;
    } while (cursor !== undefined && cursor !== '');

    return tools;
  }

  async callTool(name: string, args: Record<string, unknown>): Promise<string> {
    const result = await this.#client.callTool({ name, arguments: args });
    return truncateToolResult(toolResultText(result));
  }

  async close(): Promise<void> {
    await this.#client.close();
  }
}

function toolResultText(result: unknown): string {
  if (typeof result !== 'object' || !result)
    return '';

  const record = result as Record<string, unknown>;
  const parts: string[] = [];
  const content = record['content'];

  if (Array.isArray(content))
    for (const block of content) parts.push(blockText(block));
  else if (record['structuredContent'] !== undefined)
    parts.push(JSON.stringify(record['structuredContent']));
  else if (record['toolResult'] !== undefined)
    parts.push(JSON.stringify(record['toolResult']));

  const text = parts.filter((part) => part !== '').join('\n');

  if (record['isError'] === true)
    return text === ''
      ? 'Tool error'
      : text;

  return text;
}

function blockText(block: unknown): string {
  if (typeof block !== 'object' || !block)
    return '';

  const record = block as Record<string, unknown>;
  const type = record['type'];

  if (type === 'text' && typeof record['text'] === 'string')
    return record['text'];

  if (type === 'resource') {
    const resource = record['resource'];
    const resourceHasText = typeof resource === 'object' && resource && 'text' in resource;

    if (resourceHasText) {
      const text = (resource as Record<string, unknown>)['text'];

      if (typeof text === 'string')
        return text;
    }
  }

  if (type === 'resource_link' && typeof record['uri'] === 'string')
    return record['uri'];

  if (typeof type === 'string')
    return `[${type} omitted]`;

  return '';
}
