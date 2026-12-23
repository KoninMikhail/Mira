/**
 * Harness pack: everything model-specific the worker needs to run a command.
 * Packs are loaded from MIRA_HARNESS_DIR at startup.
 */
import type { ContextBudgetEstimate } from './context-budget.ts';

export const HARNESS_FILES = [
  'system/review.md',
  'system/review-tools.md',
  'system/assistant.md',
  'system/assistant-tools.md',
  'prompts/review.md',
  'prompts/assistant.md',
] as const;

export type HarnessFile = (typeof HARNESS_FILES)[number];

export const OPTIONAL_HARNESS_FILES = [
  'prompts/intent.md',
  'system/review-agent.md',
  'prompts/review-agent.md',
] as const;

export type OptionalHarnessFile = (typeof OPTIONAL_HARNESS_FILES)[number];

export type PackFiles = Readonly<Record<HarnessFile, string>>
  & Readonly<Partial<Record<OptionalHarnessFile, string>>>;

export type ReviewMode = 'chunked' | 'agent';

export interface ReviewSettings {
  maxChunkTokens: number;
  estimate: ContextBudgetEstimate;
  attempts: number;
  mode: ReviewMode;
}

export interface McpStdioServerSpec {
  name: string;
  transport: 'stdio';
  command: string;
  args: readonly string[];
  /** Values may contain `${MIRA_MCP_*}` references, resolved at startup. */
  env: Readonly<Record<string, string>>;
  tools?: readonly string[];
}

export interface McpHttpServerSpec {
  name: string;
  transport: 'http';
  url: string;
  /** Values may contain `${MIRA_MCP_*}` references, resolved at startup. */
  headers: Readonly<Record<string, string>>;
  tools?: readonly string[];
}

export type McpServerSpec = McpStdioServerSpec | McpHttpServerSpec;

export interface RepoRulesSettings {
  /** 0 turns the repository rules tail off. */
  maxBytes: number;
}

export interface HarnessPack {
  readonly name: string;
  /** `<name>@<sha8>`; changes whenever a file or a setting of the resolved pack changes. */
  readonly revision: string;
  readonly files: PackFiles;
  readonly review: Readonly<ReviewSettings>;
  readonly repoRules: Readonly<RepoRulesSettings>;
  /** Engines this pack supports; absent means any engine. */
  engines?: readonly string[];
  /** Engine options from pack.yml `params`, merged along `extends`; `{}` when none. */
  readonly params: Readonly<Record<string, unknown>>;
  /** Seed HOME directory for CLI engines, from the nearest pack with home/. */
  homeDir?: string;
  /** MCP servers for engines with worker tools; `[]` when none. */
  readonly mcp: readonly McpServerSpec[];
}

export interface HarnessCatalog {
  readonly defaultPack: string;
  /** Pack of the first `models` rule that matches, else the default pack. */
  forModel(model: string): HarnessPack;
  /** Every pack, sorted by name. */
  packs(): readonly HarnessPack[];
  /** The default pack plus packs named in harness.yml models, unique, sorted by name. */
  routed(): readonly HarnessPack[];
}

/** One pack directory as read from disk, before validation. */
export interface RawPack {
  /** Parsed `pack.yml`; `undefined` when the file is absent; `null` for an empty file. */
  config: unknown;
  /** Files present in this pack's own directory (not inherited). */
  files: Partial<Record<HarnessFile | OptionalHarnessFile, string>>;
  /** Absolute path of `<pack>/home` and a digest of its files. Absent when there is no home/. */
  home?: { dir: string; digest: string };
}

/** A harness directory as read from disk, before validation. */
export interface RawHarness {
  /** Parsed `harness.yml`. */
  manifest: unknown;
  /** Key = pack directory name. */
  packs: Readonly<Record<string, RawPack>>;
}

/** Invalid harness. The message always starts with `harness: `. */
export class HarnessError extends Error {
  constructor(message: string) {
    super(`harness: ${message}`);
    this.name = 'HarnessError';
  }
}
