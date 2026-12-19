/**
 * Strict parsers for `harness.yml` and `pack.yml` after YAML parsing.
 * Unknown keys are errors. Format: docs/03-reference/harness.md.
 */
import { isRecord } from '../../shared/lib/guards/index.ts';
import {
  HarnessError,
  type ContextBudgetEstimate,
  type RepoRulesSettings,
  type ReviewMode,
  type ReviewSettings,
} from '../ports/index.ts';
import {
  ENGINE_NAME_PATTERN,
  MAX_ATTEMPTS,
  MAX_CHUNK_TOKENS,
  MAX_RULES_BYTES,
} from './constants.ts';
import { parseMcpServers } from './mcp.ts';
import type { HarnessManifest, ModelRule, PackConfig } from './types.ts';

const MANIFEST_KEYS: readonly string[] = ['version', 'default', 'models'];
const RULE_KEYS: readonly string[] = ['match', 'pack'];
const PACK_KEYS: readonly string[] = ['extends', 'review', 'repoRules', 'engines', 'params', 'mcp'];
const REVIEW_KEYS: readonly string[] = ['maxChunkTokens', 'estimate', 'attempts', 'mode'];
const REPO_RULES_KEYS: readonly string[] = ['maxBytes'];
const ESTIMATES: readonly string[] = ['bytes', 'tokenizer'];

function isName(value: unknown): value is string {
  return typeof value === 'string' && value.trim() !== '';
}

function isIntegerIn(value: unknown, min: number, max: number): value is number {
  if (typeof value !== 'number' || !Number.isInteger(value))
    return false;
  return value >= min && value <= max;
}

function unknownKey(
  record: Record<string, unknown>,
  allowed: readonly string[],
): string | undefined {
  return Object.keys(record).find((key) => !allowed.includes(key));
}

export function parseHarnessManifest(value: unknown): HarnessManifest {
  if (!isRecord(value))
    throw new HarnessError('harness.yml must be a mapping');
  const extra = unknownKey(value, MANIFEST_KEYS);
  if (extra !== undefined)
    throw new HarnessError(`harness.yml: unknown key "${extra}"`);
  if (value['version'] !== 1)
    throw new HarnessError('harness.yml: version must be 1');
  const defaultPack = value['default'];
  if (!isName(defaultPack))
    throw new HarnessError('harness.yml: default must be a pack name');
  return { version: 1, defaultPack, models: parseModels(value['models']) };
}

function parseModels(value: unknown): ModelRule[] {
  if (value === undefined)
    return [];
  if (!Array.isArray(value))
    throw new HarnessError('harness.yml: models must be a list');
  const items: readonly unknown[] = value;
  return items.map((item, index) => parseRule(item, index));
}

function parseRule(item: unknown, index: number): ModelRule {
  const where = `harness.yml: models[${String(index)}]`;
  if (!isRecord(item))
    throw new HarnessError(`${where} needs string match and pack`);
  const match = item['match'];
  const pack = item['pack'];
  if (!isName(match) || !isName(pack))
    throw new HarnessError(`${where} needs string match and pack`);
  const extra = unknownKey(item, RULE_KEYS);
  if (extra !== undefined)
    throw new HarnessError(`${where}: unknown key "${extra}"`);
  return { match, pack };
}

export function parsePackConfig(packName: string, value: unknown): PackConfig {
  if (value === undefined || value === null)
    return {};
  const where = `pack "${packName}"`;
  if (!isRecord(value))
    throw new HarnessError(`${where}: pack.yml must be a mapping`);
  const extra = unknownKey(value, PACK_KEYS);
  if (extra !== undefined)
    throw new HarnessError(`${where}: unknown key "${extra}"`);
  const config: PackConfig = {};
  if (Object.hasOwn(value, 'extends'))
    config.extends = parseExtends(where, value['extends']);
  if (Object.hasOwn(value, 'review'))
    config.review = parseReview(where, value['review']);
  if (Object.hasOwn(value, 'repoRules'))
    config.repoRules = parseRepoRules(where, value['repoRules']);
  if (Object.hasOwn(value, 'engines'))
    config.engines = parseEngines(where, value['engines']);
  if (Object.hasOwn(value, 'params'))
    config.params = parseParams(where, value['params']);
  if (Object.hasOwn(value, 'mcp'))
    config.mcp = parseMcpServers(where, value['mcp']);
  return config;
}

function parseExtends(where: string, value: unknown): string {
  if (!isName(value))
    throw new HarnessError(`${where}: extends must be a pack name`);
  return value;
}

function parseEngines(where: string, value: unknown): string[] {
  if (!Array.isArray(value) || value.length === 0)
    throw new HarnessError(`${where}: engines must be a non-empty list of engine names`);
  const items: readonly unknown[] = value;
  const engines: string[] = [];
  for (const item of items) {
    if (typeof item !== 'string' || !ENGINE_NAME_PATTERN.test(item))
      throw new HarnessError(`${where}: engines: ${JSON.stringify(item)} is not an engine name`);
    if (!engines.includes(item))
      engines.push(item);
  }
  return engines;
}

function parseParams(where: string, value: unknown): Record<string, unknown> {
  if (!isRecord(value))
    throw new HarnessError(`${where}: params must be a mapping`);
  return { ...value };
}

function parseReview(where: string, value: unknown): Partial<ReviewSettings> {
  if (!isRecord(value))
    throw new HarnessError(`${where}: review must be a mapping`);
  const extra = unknownKey(value, REVIEW_KEYS);
  if (extra !== undefined)
    throw new HarnessError(`${where}: unknown key "review.${extra}"`);
  const review: Partial<ReviewSettings> = {};
  if (Object.hasOwn(value, 'maxChunkTokens'))
    review.maxChunkTokens = parseChunkTokens(where, value['maxChunkTokens']);
  if (Object.hasOwn(value, 'estimate'))
    review.estimate = parseEstimate(where, value['estimate']);
  if (Object.hasOwn(value, 'attempts'))
    review.attempts = parseAttempts(where, value['attempts']);
  if (Object.hasOwn(value, 'mode'))
    review.mode = parseMode(where, value['mode']);
  return review;
}

function parseChunkTokens(where: string, value: unknown): number {
  if (!isIntegerIn(value, 1, MAX_CHUNK_TOKENS))
    throw new HarnessError(
      `${where}: review.maxChunkTokens must be an integer from 1 to ${String(MAX_CHUNK_TOKENS)}`,
    );
  return value;
}

function parseEstimate(where: string, value: unknown): ContextBudgetEstimate {
  if (typeof value !== 'string' || !ESTIMATES.includes(value))
    throw new HarnessError(`${where}: review.estimate must be bytes or tokenizer`);
  return value as ContextBudgetEstimate;
}

function parseMode(where: string, value: unknown): ReviewMode {
  if (value === 'chunked' || value === 'agent')
    return value;
  throw new HarnessError(`${where}: review.mode must be chunked or agent`);
}

function parseAttempts(where: string, value: unknown): number {
  if (!isIntegerIn(value, 1, MAX_ATTEMPTS))
    throw new HarnessError(
      `${where}: review.attempts must be an integer from 1 to ${String(MAX_ATTEMPTS)}`,
    );
  return value;
}

function parseRepoRules(where: string, value: unknown): Partial<RepoRulesSettings> {
  if (!isRecord(value))
    throw new HarnessError(`${where}: repoRules must be a mapping`);
  const extra = unknownKey(value, REPO_RULES_KEYS);
  if (extra !== undefined)
    throw new HarnessError(`${where}: unknown key "repoRules.${extra}"`);
  const rules: Partial<RepoRulesSettings> = {};
  if (Object.hasOwn(value, 'maxBytes')) {
    const maxBytes = value['maxBytes'];
    if (!isIntegerIn(maxBytes, 0, MAX_RULES_BYTES))
      throw new HarnessError(
        `${where}: repoRules.maxBytes must be an integer from 0 to ${String(MAX_RULES_BYTES)}`,
      );
    rules.maxBytes = maxBytes;
  }
  return rules;
}
