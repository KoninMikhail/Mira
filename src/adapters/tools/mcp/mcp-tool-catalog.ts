/**
 * One {@link WorkerToolCatalog} over connected MCP sessions. Tool names seen by the
 * model are `{server}__{tool}` so two servers can expose the same remote name.
 */
import type { WorkerToolCatalog, WorkerToolDefinition } from '../../../worker/ports/index.ts';
import { functionName } from './function-name.ts';
import type { McpListedTool, McpSession, McpSessionBinding } from './types.ts';

interface Route {
  remoteName: string;
  session: McpSession;
}

export class McpToolCatalog implements WorkerToolCatalog {
  readonly #definitions: readonly WorkerToolDefinition[];
  readonly #routes: ReadonlyMap<string, Route>;
  readonly #sessions: readonly McpSession[];

  private constructor(
    definitions: readonly WorkerToolDefinition[],
    routes: ReadonlyMap<string, Route>,
    sessions: readonly McpSession[],
  ) {
    this.#definitions = definitions;
    this.#routes = routes;
    this.#sessions = sessions;
  }

  static async open(bindings: readonly McpSessionBinding[]): Promise<McpToolCatalog> {
    const definitions: WorkerToolDefinition[] = [];
    const routes = new Map<string, Route>();

    for (const binding of bindings) {
      const listed = await binding.session.listTools();
      const selected = selectTools(binding, listed);

      for (const tool of selected) {
        const name = functionName(binding.server, tool.name);

        if (routes.has(name))
          throw new Error(`Duplicate MCP tool name: ${name}`);

        routes.set(name, { remoteName: tool.name, session: binding.session });
        definitions.push({
          name,
          description: tool.description?.trim() || tool.name,
          inputSchema: objectSchema(tool.inputSchema),
        });
      }
    }

    return new McpToolCatalog(
      definitions,
      routes,
      bindings.map((binding) => binding.session),
    );
  }

  list(): readonly WorkerToolDefinition[] {
    return this.#definitions;
  }

  async call(name: string, args: unknown): Promise<string> {
    const route = this.#routes.get(name);

    if (!route)
      throw new Error(`Unknown tool: ${name}`);

    return route.session.callTool(route.remoteName, argumentRecord(args));
  }

  async close(): Promise<void> {
    const results = await Promise.allSettled(this.#sessions.map((session) => session.close()));
    const failed = results.find((result) => result.status === 'rejected');

    if (failed?.status === 'rejected') {
      const reason: unknown = failed.reason;
      const message = reason instanceof Error
        ? reason.message
        : String(reason);
      throw new Error(`MCP close failed: ${message}`);
    }
  }
}

function selectTools(
  binding: McpSessionBinding,
  listed: readonly McpListedTool[],
): McpListedTool[] {
  if (!binding.allow)
    return [...listed];

  const byName = new Map(listed.map((tool) => [tool.name, tool]));
  const selected: McpListedTool[] = [];

  for (const name of binding.allow) {
    const tool = byName.get(name);

    if (!tool)
      throw new Error(`MCP server ${binding.server} has no tool ${name}`);

    selected.push(tool);
  }

  return selected;
}

function objectSchema(schema: Record<string, unknown>): Record<string, unknown> {
  if (schema['type'] === 'object')
    return schema;

  return { type: 'object', properties: {}, additionalProperties: true };
}

function argumentRecord(args: unknown): Record<string, unknown> {
  if (args == null)
    return {};

  if (typeof args === 'object' && !Array.isArray(args))
    return args as Record<string, unknown>;

  return { value: args };
}
