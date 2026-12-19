/** Does a harness fit the worker's engine? Checked once at startup and per command. */
import { HarnessError, type HarnessCatalog, type HarnessPack } from '../ports/index.ts';
import { packSupportsEngine } from './pack-supports-engine.ts';

export interface EngineInfo {
  readonly name: string;
  readonly capabilities: { readonly workspace: boolean; readonly tools: boolean };
  validateParams?(params: Readonly<Record<string, unknown>>): string | undefined;
}

function capabilityProblem(pack: HarnessPack, engine: EngineInfo): string | undefined {
  if (pack.review.mode === 'agent' && !engine.capabilities.workspace)
    return `review.mode agent needs an engine with workspace access; engine "${engine.name}" has none`;
  if (pack.mcp.length > 0 && !engine.capabilities.tools)
    return `mcp servers are set, but engine "${engine.name}" runs its own tools; configure them in the pack home/ instead`;
  return undefined;
}

function paramsProblem(pack: HarnessPack, engine: EngineInfo): string | undefined {
  const hasParams = Object.keys(pack.params).length > 0;
  if (!engine.validateParams)
    return hasParams
      ? `params are set, but engine "${engine.name}" takes none`
      : undefined;
  const problem = engine.validateParams(pack.params);
  return problem === undefined
    ? undefined
    : `params: ${problem}`;
}

export function assertHarnessFitsEngine(catalog: HarnessCatalog, engine: EngineInfo): void {
  const routed = catalog.routed();
  const fallback = routed.find((pack) => pack.name === catalog.defaultPack);
  if (!!fallback && !packSupportsEngine(fallback, engine.name))
    throw new HarnessError(
      `default pack "${fallback.name}" does not support engine "${engine.name}"`,
    );
  for (const pack of routed) {
    if (!packSupportsEngine(pack, engine.name))
      continue;
    const problem = paramsProblem(pack, engine);
    if (problem !== undefined)
      throw new HarnessError(`pack "${pack.name}": ${problem}`);
    const capability = capabilityProblem(pack, engine);
    if (capability !== undefined)
      throw new HarnessError(`pack "${pack.name}": ${capability}`);
  }
}
