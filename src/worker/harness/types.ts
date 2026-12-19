/** Parsed `harness.yml` and `pack.yml` shapes. */
import type { McpServerSpec, RepoRulesSettings, ReviewSettings } from '../ports/index.ts';

export interface ModelRule {
  match: string;
  pack: string;
}

export interface HarnessManifest {
  version: 1;
  defaultPack: string;
  models: ModelRule[];
}

export interface PackConfig {
  extends?: string;
  review?: Partial<ReviewSettings>;
  repoRules?: Partial<RepoRulesSettings>;
  engines?: string[];
  params?: Record<string, unknown>;
  mcp?: McpServerSpec[];
}
