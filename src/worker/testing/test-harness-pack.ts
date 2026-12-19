import { DEFAULT_REPO_RULES, DEFAULT_REVIEW_SETTINGS } from '../harness/index.ts';
import type {
  HarnessFile,
  HarnessPack,
  McpServerSpec,
  OptionalHarnessFile,
  RepoRulesSettings,
  ReviewSettings,
} from '../ports/index.ts';

export const TEST_HARNESS_FILES: Readonly<Record<HarnessFile, string>> = {
  'system/review.md': 'review system',
  'system/review-tools.md': 'review system with tools',
  'system/assistant.md': 'assistant system',
  'system/assistant-tools.md': 'assistant system with tools',
  'prompts/review.md': '{{mr.title}} review template',
  'prompts/assistant.md': '{{mr.title}} assistant template',
};

export interface TestHarnessPackOverrides {
  name?: string;
  revision?: string;
  files?: Partial<Record<HarnessFile | OptionalHarnessFile, string>>;
  review?: Partial<ReviewSettings>;
  repoRules?: Partial<RepoRulesSettings>;
  engines?: readonly string[];
  params?: Readonly<Record<string, unknown>>;
  homeDir?: string;
  mcp?: readonly McpServerSpec[];
}

/** Defaults: name `test`, revision `test@00000000`, DEFAULT_REVIEW_SETTINGS, DEFAULT_REPO_RULES. */
export function testHarnessPack(overrides: TestHarnessPackOverrides = {}): HarnessPack {
  const name = overrides.name ?? 'test';
  const pack: HarnessPack = {
    name,
    revision: overrides.revision ?? `${name}@00000000`,
    files: { ...TEST_HARNESS_FILES, ...overrides.files },
    review: { ...DEFAULT_REVIEW_SETTINGS, ...overrides.review },
    repoRules: { ...DEFAULT_REPO_RULES, ...overrides.repoRules },
    params: overrides.params ?? {},
    mcp: overrides.mcp ?? [],
  };
  if (overrides.engines)
    pack.engines = overrides.engines;
  if (overrides.homeDir !== undefined)
    pack.homeDir = overrides.homeDir;
  return pack;
}
