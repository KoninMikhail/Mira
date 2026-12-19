/** `<name>@<sha8>` over the resolved files and settings of one pack. */
import { createHash } from 'node:crypto';

import {
  HARNESS_FILES,
  OPTIONAL_HARNESS_FILES,
  type McpServerSpec,
  type PackFiles,
  type RepoRulesSettings,
  type ReviewSettings,
} from '../ports/index.ts';

export interface PackContent {
  files: PackFiles;
  review: Readonly<ReviewSettings>;
  repoRules: Readonly<RepoRulesSettings>;
  engines: readonly string[] | undefined;
  params: Readonly<Record<string, unknown>>;
  home: string | undefined;
  mcp: readonly McpServerSpec[];
}

export function packRevision(name: string, content: PackContent): string {
  const canonical = JSON.stringify({
    files: HARNESS_FILES.map((file) => [file, content.files[file]]),
    optionalFiles: OPTIONAL_HARNESS_FILES.map((file) => [file, content.files[file] ?? null]),
    review: [
      content.review.maxChunkTokens,
      content.review.estimate,
      content.review.attempts,
      content.review.mode,
    ],
    repoRules: [content.repoRules.maxBytes],
    engines: content.engines ?? null,
    params: content.params,
    home: content.home ?? null,
    mcp: content.mcp,
  });
  const sha8 = createHash('sha256').update(canonical, 'utf8').digest('hex').slice(0, 8);
  return `${name}@${sha8}`;
}
