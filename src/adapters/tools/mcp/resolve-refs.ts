/**
 * Replace ${MIRA_MCP_*} references in MCP env and header values. The harness module has already
 * checked the names.
 */
import type { McpServerSpec } from '../../../worker/ports/harness.ts';

const REF = /\$\{([^}]*)\}/g;

function resolveMap(
  map: Readonly<Record<string, string>>,
  lookup: (name: string) => string,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(map).map(([key, text]) => [
      key,
      text.replaceAll(REF, (_ref, name: string) => lookup(name)),
    ]),
  );
}

export function resolveMcpRefs(
  server: McpServerSpec,
  lookup: (name: string) => string,
): McpServerSpec {
  if (server.transport === 'stdio')
    return { ...server, env: resolveMap(server.env, lookup) };
  return { ...server, headers: resolveMap(server.headers, lookup) };
}
