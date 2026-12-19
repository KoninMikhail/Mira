/**
 * Review command handler. Chunked mode: one model call per diff unit. Agent mode:
 * one call for the whole MR; the agent reads the change from the checkout. Each
 * call is retried up to the pack's review.attempts when the reply is not valid review JSON.
 */
import type { ReviewCommand, ReviewResult, TokenUsage } from '../../../contracts/worker/index.ts';
import { errorMessage } from '../../../shared/lib/errors/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type HarnessPack,
  type LlmTask,
  type OptionalHarnessFile,
  type WorkerToolCatalog,
} from '../../ports/index.ts';
import type { HandlerContext, HandlerOutput, KindHandler } from '../../runtime/index.ts';
import { promptMrView, sumUsage } from '../../shared/index.ts';
import { aggregateResults } from './aggregate.ts';
import { EMPTY_REVIEW_SUMMARY } from './constants.ts';
import { normalizeFindings } from './normalize.ts';
import { parseReviewText } from './parse-review-text.ts';
import { partitionReview } from './partition.ts';
import { renderReviewPrompt } from './prompt.ts';
import type { ReviewUnit, ReviewUnitContext } from './types.ts';

const WHOLE_MR = { maxChunkTokens: Number.MAX_SAFE_INTEGER, estimate: 'bytes' } as const;

function packFile(pack: HarnessPack, file: OptionalHarnessFile): string {
  const text = pack.files[file];
  if (text === undefined)
    throw new Error(`harness pack "${pack.name}" has no ${file}`);
  return text;
}

function degradedAfterRetry(cause: unknown): Error {
  const message = `Review degraded after retry: model output could not be validated.\n${errorMessage(cause)}`;
  if (cause instanceof Error)
    return new Error(message, { cause });
  return new Error(message);
}

function usableTools(ctx: HandlerContext<ReviewCommand>): WorkerToolCatalog | undefined {
  const tools = ctx.tools;
  if (!isPresent(tools))
    return undefined;
  if (!ctx.llm.capabilities.tools)
    return undefined;
  if (tools.list().length === 0)
    return undefined;
  return tools;
}

interface UnitCall {
  templateBody: string;
  attempts: number;
  rules: string;
  system: string;
  catalog: WorkerToolCatalog | undefined;
  workspaceDir: string;
  withDiff: boolean;
  addUsage: (usage: TokenUsage | undefined) => void;
}

async function reviewUnit(
  ctx: HandlerContext<ReviewCommand>,
  unit: ReviewUnit,
  call: UnitCall,
): Promise<ReviewResult> {
  const rendered = renderReviewPrompt(
    call.templateBody,
    unit.context,
    ctx.command.policy.ignoredGlobs,
  );
  const diffBlock = call.withDiff
    ? `\n\n# Unified diff\n${unit.context.diff}`
    : '';
  const user = `${rendered}${diffBlock}${call.rules}`;
  const task: LlmTask = {
    model: ctx.command.model,
    messages: [
      { role: 'system', content: call.system },
      { role: 'user', content: user },
    ],
    output: { type: 'json', schemaName: 'review' },
    signal: ctx.signal,
    deadlineAt: ctx.deadlineAt,
  };

  if (ctx.llm.capabilities.workspace)
    task.workspaceDir = call.workspaceDir;
  if (isPresent(call.catalog))
    task.tools = call.catalog;
  if (Object.keys(ctx.harness.params).length > 0)
    task.params = ctx.harness.params;
  if (isPresent(ctx.harness.homeDir))
    task.homeDir = ctx.harness.homeDir;

  let lastParse: unknown;

  for (let attempt = 0; attempt < call.attempts; attempt += 1)
    try {
      const outcome = await ctx.llm.run(task);
      call.addUsage(outcome.usage);
      return parseReviewText(outcome.text);
    } catch (error: unknown) {
      if (ctx.signal.aborted)
        throw error;
      if (error instanceof LlmError)
        throw error;
      lastParse = error;
    }

  throw degradedAfterRetry(lastParse);
}

export function createReviewHandler(): KindHandler<'review'> {
  return {
    kind: 'review',
    needsWorkspace: true,
    async handle(ctx): Promise<HandlerOutput<ReviewResult>> {
      const workspace = ctx.workspace;
      if (!isPresent(workspace))
        throw new Error('review handler requires a workspace');

      const pack = ctx.harness;
      const agent = pack.review.mode === 'agent';
      const diff = await workspace.diff();
      const rules = await workspace.readRules(pack.repoRules.maxBytes);
      const { command } = ctx;
      const context: ReviewUnitContext = { ...promptMrView(command, command.payload.ci), diff };
      const units = partitionReview(context, {
        ignoredGlobs: command.policy.ignoredGlobs,
        contextBudget: agent
          ? WHOLE_MR
          : { maxChunkTokens: pack.review.maxChunkTokens, estimate: pack.review.estimate },
      });
      const harnessRevision = pack.revision;

      if (units.length === 0)
        return {
          output: { verdict: 'ok', summary: EMPTY_REVIEW_SUMMARY, findings: [] },
          degradations: [],
          harnessRevision,
        };

      const catalog = usableTools(ctx);
      const systemFile = isPresent(catalog)
        ? 'system/review-tools.md'
        : 'system/review.md';
      const system = agent
        ? packFile(pack, 'system/review-agent.md').trim()
        : pack.files[systemFile].trim();
      const results: ReviewResult[] = [];
      const failedUnitIds: string[] = [];
      let lastError: unknown;
      let usage: TokenUsage | undefined;
      const call: UnitCall = {
        templateBody: agent
          ? packFile(pack, 'prompts/review-agent.md')
          : pack.files['prompts/review.md'],
        attempts: pack.review.attempts,
        rules,
        system,
        catalog,
        workspaceDir: workspace.dir,
        withDiff: !agent,
        addUsage(next) {
          usage = sumUsage(usage, next);
        },
      };

      for (const unit of units)
        try {
          results.push(await reviewUnit(ctx, unit, call));
        } catch (error: unknown) {
          if (ctx.signal.aborted)
            throw error;
          failedUnitIds.push(unit.id);
          lastError = error;
          ctx.logger.warn('review.unit.error', {
            commandId: command.commandId,
            unit: unit.id,
            error: errorMessage(error),
          });
        }

      if (results.length === 0) {
        if (lastError instanceof Error)
          throw lastError;
        throw new Error(errorMessage(lastError));
      }

      const merged = aggregateResults({ results, skippedUnitIds: failedUnitIds });
      const normalized = normalizeFindings(merged.findings, {
        strictness: command.policy.strictness,
        ignoredGlobs: command.policy.ignoredGlobs,
        maxFindings: command.policy.maxFindings,
      });
      const output: ReviewResult = {
        ...merged,
        findings: normalized.findings.map((item) => item.finding),
      };
      const returned: HandlerOutput<ReviewResult> = {
        output,
        degradations: isPresent(output.degradations)
          ? output.degradations
          : [],
        harnessRevision,
      };

      if (isPresent(usage))
        returned.usage = usage;

      return returned;
    },
  };
}
