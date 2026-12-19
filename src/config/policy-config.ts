/**
 * Load and validate the global Mira policy YAML (`/etc/mira/config.yml`).
 * Parses snake_case keys from docs/03-reference/policy-config.md into typed camelCase
 * structures; fails early with precise {@link PolicyConfigError} messages.
 */
import { parse as parseYaml } from 'yaml';

import { defaultProjectPolicy } from '../core/policy/defaults.ts';
import type {
  DecompositionPolicy,
  PolicyConfig,
  ProjectPolicy,
  ReviewLocale,
  ReviewOnPolicy,
  Strictness,
} from '../core/policy/types.ts';

export class PolicyConfigError extends Error {}

const STRICTNESS_VALUES: readonly Strictness[] = ['strict', 'balanced', 'lenient'];
const LOCALE_VALUES: readonly ReviewLocale[] = ['ru', 'en'];
const DECOMPOSITION_MODES: ReadonlyArray<DecompositionPolicy['mode']> = ['single'];
const REVIEW_ON_TRIGGERS = ['open', 'ready', 'push', 'reopen', 'manual'] as const;
type ReviewOnTrigger = (typeof REVIEW_ON_TRIGGERS)[number];

function fail(path: string, message: string): never {
  throw new PolicyConfigError(`${path}: ${message}`);
}

function requireField(record: Record<string, unknown>, key: string, path: string): unknown {
  const value = record[key];
  if (value === undefined)
    fail(`${path}.${key}`, 'required');
  return value;
}

function expectRecord(value: unknown, path: string): Record<string, unknown> {
  const isRecord = value !== null && typeof value === 'object' && !Array.isArray(value);
  if (!isRecord)
    fail(path, 'expected object');

  return value as Record<string, unknown>;
}

function expectString(value: unknown, path: string): string {
  if (typeof value !== 'string' || value.trim() === '')
    fail(path, 'expected non-empty string');

  return value;
}

function expectBoolean(value: unknown, path: string): boolean {
  if (typeof value !== 'boolean')
    fail(path, 'expected boolean');

  return value;
}

function expectStringArray(value: unknown, path: string): string[] {
  if (!Array.isArray(value))
    fail(path, 'expected array of strings');

  const result: string[] = [];
  for (let i = 0; i < value.length; i++) {
    const item = value[i];

    if (typeof item !== 'string' || item.trim() === '')
      fail(`${path}[${i}]`, 'expected non-empty string');

    result.push(item);
  }
  return result;
}

function isReviewOnTrigger(value: string): value is ReviewOnTrigger {
  return (REVIEW_ON_TRIGGERS as readonly string[]).includes(value);
}

function parseReviewOn(value: unknown, path: string): ReviewOnPolicy {
  if (Array.isArray(value)) {
    const enabled = new Set<ReviewOnTrigger>();
    for (let i = 0; i < value.length; i++) {
      const item = value[i];

      if (typeof item !== 'string' || !isReviewOnTrigger(item))
        fail(
          `${path}[${i}]`,
          `expected one of ${REVIEW_ON_TRIGGERS.join(', ')}, got ${String(item)}`,
        );

      enabled.add(item);
    }
    return {
      open: enabled.has('open'),
      ready: enabled.has('ready'),
      push: enabled.has('push'),
      reopen: enabled.has('reopen'),
      manual: enabled.has('manual'),
    };
  }

  const record = expectRecord(value, path);
  const result: ReviewOnPolicy = {
    open: false,
    ready: false,
    push: false,
    reopen: false,
    manual: false,
  };
  for (const trigger of REVIEW_ON_TRIGGERS)
    if (Object.hasOwn(record, trigger))
      result[trigger] = expectBoolean(record[trigger], `${path}.${trigger}`);

  return result;
}

function parseStrictness(value: unknown, path: string): Strictness {
  const raw = expectString(value, path);

  if (!(STRICTNESS_VALUES as readonly string[]).includes(raw))
    fail(path, `expected one of ${STRICTNESS_VALUES.join(', ')}, got "${raw}"`);

  return raw as Strictness;
}

function parseLocale(value: unknown, path: string): ReviewLocale {
  const locale = expectString(value, path);

  if (!(LOCALE_VALUES as readonly string[]).includes(locale))
    fail(path, `expected one of ${LOCALE_VALUES.join(', ')}, got "${locale}"`);

  return locale as ReviewLocale;
}

function parseDecomposition(value: unknown, path: string): DecompositionPolicy {
  const record = expectRecord(value, path);
  const mode = expectString(requireField(record, 'mode', path), `${path}.mode`);
  const knownMode = (DECOMPOSITION_MODES as readonly string[]).includes(
    mode as DecompositionPolicy['mode'],
  );

  if (!knownMode)
    fail(`${path}.mode`, `expected one of ${DECOMPOSITION_MODES.join(', ')}, got "${mode}"`);

  return { mode: mode as DecompositionPolicy['mode'] };
}

function parsePartialProjectPolicy(value: unknown, path: string): Partial<ProjectPolicy> {
  const record = expectRecord(value, path);
  const result: Partial<ProjectPolicy> = {};

  if (Object.hasOwn(record, 'review_on'))
    result.reviewOn = parseReviewOn(record['review_on'], `${path}.review_on`);
  else if (Object.hasOwn(record, 'reviewOn'))
    result.reviewOn = parseReviewOn(record['reviewOn'], `${path}.reviewOn`);

  if (Object.hasOwn(record, 'strictness'))
    result.strictness = parseStrictness(record['strictness'], `${path}.strictness`);

  if (Object.hasOwn(record, 'ignored_globs'))
    result.ignoredGlobs = expectStringArray(record['ignored_globs'], `${path}.ignored_globs`);
  else if (Object.hasOwn(record, 'ignoredGlobs'))
    result.ignoredGlobs = expectStringArray(record['ignoredGlobs'], `${path}.ignoredGlobs`);

  const budgetMessage =
    'removed; the review budget now lives in the worker harness pack (review.maxChunkTokens)';
  if (Object.hasOwn(record, 'context_budget'))
    fail(`${path}.context_budget`, budgetMessage);
  if (Object.hasOwn(record, 'contextBudget'))
    fail(`${path}.contextBudget`, budgetMessage);

  if (Object.hasOwn(record, 'decomposition'))
    result.decomposition = parseDecomposition(record['decomposition'], `${path}.decomposition`);

  if (Object.hasOwn(record, 'model'))
    result.model = expectString(record['model'], `${path}.model`);

  if (Object.hasOwn(record, 'locale'))
    result.locale = parseLocale(record['locale'], `${path}.locale`);

  if (Object.hasOwn(record, 'profile'))
    fail(`${path}.profile`, 'removed; stack advice now lives in a worker harness pack prompt');

  return result;
}

function parseProjectPolicy(value: unknown, path: string): ProjectPolicy {
  const partial = parsePartialProjectPolicy(value, path);
  return {
    reviewOn: partial.reviewOn ?? defaultProjectPolicy.reviewOn,
    strictness: partial.strictness ?? defaultProjectPolicy.strictness,
    ignoredGlobs: partial.ignoredGlobs ?? defaultProjectPolicy.ignoredGlobs,
    decomposition: partial.decomposition ?? defaultProjectPolicy.decomposition,
    model: partial.model ?? defaultProjectPolicy.model,
    locale: partial.locale ?? defaultProjectPolicy.locale,
  };
}

function parsePolicyRoot(value: unknown): PolicyConfig {
  const root = expectRecord(value, 'config');
  if (Object.hasOwn(root, 'discovery'))
    fail('config.discovery', 'removed; delete this key (projects connect through webhooks)');
  const defaults = requireField(root, 'defaults', 'config');
  const projectsRaw = root['projects'];
  const projects: Record<string, Partial<ProjectPolicy>> = {};

  if (projectsRaw !== undefined) {
    const projectsRecord = expectRecord(projectsRaw, 'config.projects');
    for (const projectPath of Object.keys(projectsRecord))
      projects[projectPath] = parsePartialProjectPolicy(
        projectsRecord[projectPath],
        `config.projects.${projectPath}`,
      );
  }

  return {
    defaults: parseProjectPolicy(defaults, 'config.defaults'),
    projects,
  };
}

/**
 * Parse and validate a policy YAML document. Pure — no filesystem access.
 * Missing optional fields in `defaults` fall back to {@link defaultProjectPolicy}.
 */
export function parsePolicyConfig(yamlText: string): PolicyConfig {
  let parsed: unknown;
  try {
    parsed = parseYaml(yamlText);
  } catch (err) {
    const message = err instanceof Error
      ? err.message
      : String(err);
    throw new PolicyConfigError(`invalid YAML: ${message}`);
  }

  if (parsed == null)
    throw new PolicyConfigError('config: expected non-empty YAML document');

  return parsePolicyRoot(parsed);
}
