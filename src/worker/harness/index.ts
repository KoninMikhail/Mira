/** Harness resolution: raw harness tree in, catalog of resolved packs out. */
export { assertHarnessFitsEngine, type EngineInfo } from './assert-harness-fits-engine.ts';
export { buildHarnessCatalog } from './build-catalog.ts';
export {
  DEFAULT_REPO_RULES,
  DEFAULT_REVIEW_SETTINGS,
  ENGINE_NAME_PATTERN,
  MAX_ATTEMPTS,
  MAX_CHUNK_TOKENS,
  MAX_EXTENDS_DEPTH,
  MAX_RULES_BYTES,
  PACK_NAME_PATTERN,
} from './constants.ts';
export { parseHarnessManifest, parsePackConfig } from './manifest.ts';
export { matchesModel } from './match.ts';
export { packSupportsEngine } from './pack-supports-engine.ts';
export { packRevision, type PackContent } from './revision.ts';
export type { HarnessManifest, ModelRule, PackConfig } from './types.ts';
