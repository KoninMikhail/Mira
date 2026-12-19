/**
 * Deterministic MR decomposition for mode `single`: one scope per MR, split only by diff byte
 * budget at file boundaries. See docs/04-architecture/decomposition-context-budget.md §3.
 */
import type { ChangedFile } from '../../../contracts/worker/index.ts';
import type { ContextBudget } from '../../ports/index.ts';
import { estimateContentSize } from './estimate-content-size.ts';
import { matchesAny } from './glob.ts';
import { parseDiffSections } from './parse-diff-sections.ts';
import type { FileDiffSection, ReviewUnit, ReviewUnitContext } from './types.ts';

export interface PartitionOptions {
  ignoredGlobs: string[];
  contextBudget: ContextBudget;
}

function filterChangedFiles(files: ChangedFile[], ignoredGlobs: string[]): ChangedFile[] {
  return files.filter((file) => {
    if (file.isBinary)
      return false;

    return !matchesAny(file.path, ignoredGlobs);
  });
}

function buildUnitContext(
  parent: ReviewUnitContext,
  diff: string,
  files: ChangedFile[],
): ReviewUnitContext {
  const context: ReviewUnitContext = {
    mrIid: parent.mrIid,
    headSha: parent.headSha,
    baseSha: parent.baseSha,
    title: parent.title,
    description: parent.description,
    sourceBranch: parent.sourceBranch,
    targetBranch: parent.targetBranch,
    changedFiles: files,
    diff,
  };

  if (parent.ci)
    context.ci = parent.ci;

  return context;
}

/**
 * Partition a review context into byte-budgeted units.
 *
 * Empty or whitespace-only diffs yield **zero** units (nothing to review).
 * All files ignored or binary-only → zero units.
 */
export function partitionReview(
  context: ReviewUnitContext,
  options: PartitionOptions,
): ReviewUnit[] {
  const eligibleFiles = filterChangedFiles(context.changedFiles, options.ignoredGlobs);

  if (eligibleFiles.length === 0)
    return [];

  const eligiblePaths = new Set(eligibleFiles.map((file) => file.path));
  const fileByPath = new Map(eligibleFiles.map((file) => [file.path, file]));

  const sections = parseDiffSections(context.diff)
    .filter((section) => eligiblePaths.has(section.path))
    .sort((left, right) => left.path.localeCompare(right.path));

  if (sections.length === 0)
    return [];

  const maxChunk = options.contextBudget.maxChunkTokens;
  const estimate = options.contextBudget.estimate;

  const units: ReviewUnit[] = [];
  let bucketSections: FileDiffSection[] = [];
  let bucketSize = 0;

  const flushBucket = (): void => {
    if (bucketSections.length === 0)
      return;

    const paths = bucketSections.map((section) => section.path);
    const diff = bucketSections.map((section) => section.content).join('\n');
    const files = paths
      .map((path) => fileByPath.get(path))
      .filter((file): file is ChangedFile => !!file);
    units.push({
      id: `unit-${units.length}`,
      context: buildUnitContext(context, diff, files),
    });
    bucketSections = [];
    bucketSize = 0;
  };

  for (const section of sections) {
    const sectionSize = estimateContentSize(section.content, estimate);

    if (sectionSize > maxChunk) {
      flushBucket();
      units.push({
        id: `unit-${units.length}`,
        context: buildUnitContext(
          context,
          section.content,
          [fileByPath.get(section.path)].filter((file): file is ChangedFile => !!file),
        ),
      });
      continue;
    }

    if (bucketSize > 0 && bucketSize + sectionSize > maxChunk)
      flushBucket();

    bucketSections.push(section);
    bucketSize += sectionSize;
  }

  flushBucket();
  return units;
}
