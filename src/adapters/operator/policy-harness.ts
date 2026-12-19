/**
 * File-backed policy editor.
 * Validates policy YAML with `parsePolicyConfig` before any write. No env writes, no secrets.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';

import { stringify } from 'yaml';

import { parsePolicyConfig } from '../../config/policy-config.ts';
import type { PolicyHarnessEditor } from '../../core/operator/index.ts';
import type { PolicyConfig, ProjectPolicy, ReviewOnPolicy } from '../../core/policy/index.ts';

export type OperatorHarnessErrorCode = 'not_found' | 'rejected';

/** Missing policy file or a rejected request. */
export class OperatorHarnessError extends Error {
  readonly code: OperatorHarnessErrorCode;
  readonly filePath?: string;

  constructor(code: OperatorHarnessErrorCode, message: string, filePath?: string) {
    super(message);
    this.name = 'OperatorHarnessError';
    this.code = code;
    if (filePath !== undefined)
      this.filePath = filePath;
  }
}

export interface FilePolicyHarnessEditorOptions {
  /** Policy YAML file. The caller supplies the path; there is no implicit default. */
  policyPath: string;
}

const REVIEW_ON_ORDER = ['open', 'ready', 'push', 'reopen', 'manual'] as const;

export class FilePolicyHarnessEditor implements PolicyHarnessEditor {
  readonly #policyPath: string;

  constructor(options: FilePolicyHarnessEditorOptions) {
    if (options.policyPath.trim() === '')
      throw new OperatorHarnessError('rejected', 'policyPath is required');
    this.#policyPath = options.policyPath;
  }

  async readPolicy(): Promise<PolicyConfig> {
    const yamlText = await readRequired(this.#policyPath);
    return parsePolicyConfig(yamlText);
  }

  async writePolicy(config: PolicyConfig): Promise<PolicyConfig> {
    const parsed = parsePolicyConfig(serializePolicyConfig(config));
    const canonical = serializePolicyConfig(parsed);
    const confirmed = parsePolicyConfig(canonical);
    await writeText(this.#policyPath, canonical);
    return confirmed;
  }
}

/**
 * Stable YAML that `parsePolicyConfig` accepts. Only PolicyConfig fields.
 * An empty default `model` is omitted: the parser rejects `model: ""` and
 * fills `""` from `defaultProjectPolicy` when the key is absent. An empty
 * model on a project override is written so validation fails instead of
 * silently dropping the override.
 */
function serializePolicyConfig(config: PolicyConfig): string {
  const projects: Record<string, Record<string, unknown>> = {};

  for (const projectPath of Object.keys(config.projects).sort()) {
    const partial = config.projects[projectPath];

    if (partial)
      projects[projectPath] = serializeProject(partial, false);
  }

  const text = stringify(
    {
      defaults: serializeProject(config.defaults, true),
      projects,
    },
    { lineWidth: 0 },
  );

  return text.endsWith('\n')
    ? text
    : `${text}\n`;
}

function serializeProject(
  policy: Partial<ProjectPolicy>,
  asDefaults: boolean,
): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  if (policy.reviewOn)
    out['review_on'] = enabledTriggers(policy.reviewOn);

  if (policy.strictness)
    out['strictness'] = policy.strictness;

  if (policy.ignoredGlobs)
    out['ignored_globs'] = [...policy.ignoredGlobs];

  if (policy.decomposition)
    out['decomposition'] = { mode: policy.decomposition.mode };

  const shouldWriteModel = policy.model !== undefined && !(asDefaults && policy.model === '');

  if (shouldWriteModel)
    out['model'] = policy.model;

  if (policy.locale)
    out['locale'] = policy.locale;

  return out;
}

function enabledTriggers(reviewOn: ReviewOnPolicy): string[] {
  const enabled: string[] = [];

  for (const trigger of REVIEW_ON_ORDER) if (reviewOn[trigger])
    enabled.push(trigger);

  return enabled;
}

async function readRequired(filePath: string): Promise<string> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (err) {
    if (isEnoent(err))
      throw new OperatorHarnessError('not_found', `file not found: ${filePath}`, filePath);

    throw err;
  }
}

async function writeText(filePath: string, body: string): Promise<void> {
  await mkdir(path.dirname(filePath), { recursive: true });
  await writeFile(filePath, body, 'utf8');
}

function isEnoent(err: unknown): boolean {
  return typeof err === 'object' && !!err && 'code' in err && err.code === 'ENOENT';
}
