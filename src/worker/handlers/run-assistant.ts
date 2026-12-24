/**
 * Shared assistant prompt for describe and reply. One text call, no retry.
 * The diff is appended after the template, the same way the review handler
 * appends a unit diff.
 */
import type { DescribeCommand, ReplyCommand, TokenUsage } from '../../contracts/worker/index.ts';
import { isPresent } from '../../shared/lib/guards/index.ts';
import type { LlmTask, WorkerToolCatalog } from '../ports/index.ts';
import type { HandlerContext } from '../runtime/index.ts';
import { promptMrView } from '../shared/index.ts';
import { renderAssistantPrompt } from './render-assistant-prompt.ts';
import type { AssistantPromptInput } from './types.ts';

function usableTools(
  ctx: HandlerContext<DescribeCommand | ReplyCommand>,
): WorkerToolCatalog | undefined {
  const tools = ctx.tools;
  if (!isPresent(tools))
    return undefined;
  if (!ctx.llm.capabilities.tools)
    return undefined;
  if (tools.list().length === 0)
    return undefined;
  return tools;
}

export async function runAssistant(
  ctx: HandlerContext<DescribeCommand | ReplyCommand>,
  input: AssistantPromptInput,
  extraTail: string,
): Promise<{ text: string; usage?: TokenUsage; harnessRevision: string }> {
  const workspace = ctx.workspace;
  if (!isPresent(workspace))
    throw new Error('assistant handler requires a workspace');

  const pack = ctx.harness;
  const diff = await workspace.diff();
  const rules = await workspace.readRules(pack.repoRules.maxBytes);
  const { command } = ctx;
  const harnessRevision = pack.revision;
  const rendered = renderAssistantPrompt(
    pack.files['prompts/assistant.md'],
    promptMrView(command, undefined),
    input,
    command.policy.ignoredGlobs,
    diff,
  );
  const user = `${rendered}\n\n# Unified diff\n${diff}${extraTail}${rules}`;
  const catalog = usableTools(ctx);
  const system = (
    isPresent(catalog)
      ? pack.files['system/assistant-tools.md']
      : pack.files['system/assistant.md']
  ).trim();
  const task: LlmTask = {
    model: command.model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content: user },
    ],
    output: { type: 'text' },
    signal: ctx.signal,
    deadlineAt: ctx.deadlineAt,
  };

  if (ctx.llm.capabilities.workspace)
    task.workspaceDir = workspace.dir;
  if (isPresent(catalog))
    task.tools = catalog;
  if (Object.keys(ctx.harness.params).length > 0)
    task.params = ctx.harness.params;
  if (isPresent(ctx.harness.homeDir))
    task.homeDir = ctx.harness.homeDir;

  const outcome = await ctx.llm.run(task);
  const returned: { text: string; usage?: TokenUsage; harnessRevision: string } = {
    text: outcome.text.trim(),
    harnessRevision,
  };

  if (isPresent(outcome.usage))
    returned.usage = outcome.usage;

  return returned;
}
