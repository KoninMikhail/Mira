/** Open the MCP servers of every routed harness pack once at startup (06-SPEC). */
import { resolveMcpRefs } from '../../adapters/tools/mcp/index.ts';
import { packSupportsEngine } from '../../worker/harness/index.ts';
import {
  HarnessError,
  type HarnessCatalog,
  type McpServerSpec,
  type WorkerLogger,
  type WorkerToolCatalog,
} from '../../worker/ports/index.ts';

export interface PackToolsDeps {
  lookup: (name: string) => string;
  connect: (
    servers: readonly McpServerSpec[],
  ) => Promise<WorkerToolCatalog & { close(): Promise<void> }>;
  logger: WorkerLogger;
}

export interface PackTools {
  readonly byPack: ReadonlyMap<string, WorkerToolCatalog>;
  close(): Promise<void>;
}

export async function openPackTools(
  catalog: HarnessCatalog,
  engine: string,
  deps: PackToolsDeps,
): Promise<PackTools> {
  const opened = new Map<string, WorkerToolCatalog & { close(): Promise<void> }>();
  const closeAll = async (): Promise<void> => {
    await Promise.all([...opened.values()].map((tools) => tools.close().catch(() => {})));
  };
  try {
    for (const pack of catalog.routed()) {
      if (!packSupportsEngine(pack, engine) || pack.mcp.length === 0)
        continue;
      const servers = pack.mcp.map((server) => resolveServer(pack.name, server, deps.lookup));
      const tools = await deps.connect(servers);
      opened.set(pack.name, tools);
      const names = tools.list().map((tool) => tool.name);
      deps.logger.info('mcp.tools', { pack: pack.name, count: names.length, tools: names });
    }
  } catch (error) {
    await closeAll();
    throw error;
  }
  return { byPack: opened, close: closeAll };
}

function resolveServer(
  pack: string,
  server: McpServerSpec,
  lookup: (name: string) => string,
): McpServerSpec {
  try {
    return resolveMcpRefs(server, lookup);
  } catch (error) {
    const message = error instanceof Error
      ? error.message
      : String(error);
    throw new HarnessError(`pack "${pack}": mcp server "${server.name}": ${message}`);
  }
}
