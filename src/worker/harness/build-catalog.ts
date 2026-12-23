/**
 * Turn a raw harness tree into a catalog: validate names and references,
 * follow `extends`, inherit settings and files, compute revisions.
 */
import { uniq } from 'es-toolkit';

import {
  HARNESS_FILES,
  HarnessError,
  OPTIONAL_HARNESS_FILES,
  type HarnessCatalog,
  type HarnessFile,
  type HarnessPack,
  type OptionalHarnessFile,
  type PackFiles,
  type RawHarness,
  type RawPack,
  type RepoRulesSettings,
  type ReviewSettings,
} from '../ports/index.ts';
import {
  DEFAULT_REPO_RULES,
  DEFAULT_REVIEW_SETTINGS,
  MAX_EXTENDS_DEPTH,
  PACK_NAME_PATTERN,
} from './constants.ts';
import { parseHarnessManifest, parsePackConfig } from './manifest.ts';
import { matchesModel } from './match.ts';
import { packRevision } from './revision.ts';
import type { HarnessManifest, PackConfig } from './types.ts';

interface ParsedPack {
  name: string;
  config: PackConfig;
  files: Partial<Record<HarnessFile | OptionalHarnessFile, string>>;
  home?: { dir: string; digest: string };
}

export function buildHarnessCatalog(raw: RawHarness): HarnessCatalog {
  const manifest = parseHarnessManifest(raw.manifest);
  const parsed = parsePacks(raw.packs);
  checkReferences(manifest, parsed);
  const resolved = new Map<string, HarnessPack>();
  for (const name of [...parsed.keys()].sort()) resolved.set(name, resolvePack(name, parsed));
  return createCatalog(manifest, resolved);
}

function parsePacks(packs: Readonly<Record<string, RawPack>>): Map<string, ParsedPack> {
  const parsed = new Map<string, ParsedPack>();
  for (const name of Object.keys(packs).sort()) {
    if (!PACK_NAME_PATTERN.test(name))
      throw new HarnessError(`pack "${name}": name must match ${PACK_NAME_PATTERN.source}`);
    const pack = packs[name];
    if (!pack)
      continue;
    const parsedPack: ParsedPack = {
      name,
      config: parsePackConfig(name, pack.config),
      files: pack.files,
    };
    if (pack.home)
      parsedPack.home = pack.home;
    parsed.set(name, parsedPack);
  }
  return parsed;
}

function checkReferences(manifest: HarnessManifest, packs: ReadonlyMap<string, ParsedPack>): void {
  if (!packs.has(manifest.defaultPack))
    throw new HarnessError(`harness.yml: default pack "${manifest.defaultPack}" does not exist`);
  for (const [index, rule] of manifest.models.entries())
    if (!packs.has(rule.pack))
      throw new HarnessError(
        `harness.yml: models[${String(index)}] points to missing pack "${rule.pack}"`,
      );
}

/** `[pack, parent, grandparent, ...]`. */
function chainOf(name: string, packs: ReadonlyMap<string, ParsedPack>): ParsedPack[] {
  const chain: ParsedPack[] = [];
  const seen: string[] = [];
  let current: string | undefined = name;
  while (current !== undefined) {
    if (seen.includes(current))
      throw new HarnessError(`pack "${name}": extends cycle ${[...seen, current].join(' -> ')}`);
    if (seen.length > MAX_EXTENDS_DEPTH)
      throw new HarnessError(
        `pack "${name}": extends chain is deeper than ${String(MAX_EXTENDS_DEPTH)}`,
      );
    const pack = packs.get(current);
    if (!pack)
      throw new HarnessError(`pack "${seen.at(-1) ?? name}": extends missing pack "${current}"`);
    seen.push(current);
    chain.push(pack);
    current = pack.config.extends;
  }
  return chain;
}

function resolvePack(name: string, packs: ReadonlyMap<string, ParsedPack>): HarnessPack {
  const chain = chainOf(name, packs);
  const review: ReviewSettings = { ...DEFAULT_REVIEW_SETTINGS };
  const repoRules: RepoRulesSettings = { ...DEFAULT_REPO_RULES };
  const merged: Record<string, unknown> = {};
  let engines: readonly string[] | undefined;
  for (const pack of [...chain].reverse()) {
    Object.assign(review, pack.config.review);
    Object.assign(repoRules, pack.config.repoRules);
    Object.assign(merged, pack.config.params);
    if (pack.config.engines)
      engines = pack.config.engines;
  }
  const params = Object.fromEntries(Object.entries(merged).filter(([, value]) => value !== null));
  const files = resolveFiles(name, chain);
  assertAgentFiles(name, review, files);
  const home = chain.find((item) => !!item.home)?.home;
  const mcp = chain.find((pack) => !!pack.config.mcp)?.config.mcp ?? [];
  const revision = packRevision(name, {
    files,
    review,
    repoRules,
    engines,
    params,
    home: home?.digest,
    mcp,
  });
  const pack: HarnessPack = { name, revision, files, review, repoRules, params, mcp };
  if (engines)
    pack.engines = engines;
  if (home)
    pack.homeDir = home.dir;
  return pack;
}

function resolveFiles(name: string, chain: readonly ParsedPack[]): PackFiles {
  const files = {} as Record<HarnessFile, string>;
  for (const file of HARNESS_FILES) {
    const text = chain.map((pack) => pack.files[file]).find((body) => body !== undefined);
    if (text === undefined)
      throw new HarnessError(`pack "${name}": missing ${file} (not in the pack or its parents)`);
    if (text.trim() === '')
      throw new HarnessError(`pack "${name}": ${file} is empty`);
    files[file] = text;
  }
  const optional: Partial<Record<OptionalHarnessFile, string>> = {};
  for (const file of OPTIONAL_HARNESS_FILES) {
    const text = chain.map((pack) => pack.files[file]).find((body) => body !== undefined);
    if (text === undefined)
      continue;
    if (text.trim() === '')
      throw new HarnessError(`pack "${name}": ${file} is empty`);
    optional[file] = text;
  }
  return { ...files, ...optional };
}

function assertAgentFiles(name: string, review: ReviewSettings, files: PackFiles): void {
  const hasAgentFiles = !!files['system/review-agent.md'] && !!files['prompts/review-agent.md'];
  if (review.mode === 'agent' && !hasAgentFiles)
    throw new HarnessError(
      `pack "${name}": review.mode agent needs system/review-agent.md and prompts/review-agent.md`,
    );
}

function createCatalog(
  manifest: HarnessManifest,
  packs: ReadonlyMap<string, HarnessPack>,
): HarnessCatalog {
  const sorted = [...packs.values()];
  const routedNames = uniq([
    manifest.defaultPack,
    ...manifest.models.map((rule) => rule.pack),
  ]).sort();
  const pick = (name: string): HarnessPack => {
    const pack = packs.get(name);
    // checkReferences guarantees the pack exists.
    if (!pack)
      throw new HarnessError(`pack "${name}" is not loaded`);
    return pack;
  };
  return {
    defaultPack: manifest.defaultPack,
    forModel(model) {
      const rule = manifest.models.find((item) => matchesModel(item.match, model));
      return pick(rule?.pack ?? manifest.defaultPack);
    },
    packs: () => sorted,
    routed: () => routedNames.map(pick),
  };
}
