/**
 * OpenAI chat-completions runner for any OpenAI-compatible API: request body,
 * JSON-mode fallback, and tool loop.
 */
import OpenAI from 'openai';
import type {
  ChatCompletion,
  ChatCompletionCreateParamsNonStreaming,
} from 'openai/resources/chat/completions/completions';
import { VERSION } from 'openai/version';

import type { TokenUsage } from '../../../contracts/worker/index.ts';
import { isPresent } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type LlmOutcome,
  type LlmRunner,
  type LlmTask,
} from '../../../worker/ports/llm.ts';
import type { WorkerToolCatalog, WorkerToolDefinition } from '../../../worker/ports/tools.ts';
import { redactSecrets } from '../redact.ts';
import { MAX_TOOL_ROUNDS } from './max-tool-rounds.ts';
import type { OpenAiRunnerOptions } from './open-ai-runner-options.ts';
import { toLlmError } from './to-llm-error.ts';
import { TOOL_RESULT_MAX } from './tool-result-max.ts';

const SDK_VERSION = VERSION;

const RESERVED_PARAMS: readonly string[] = [
  'model',
  'messages',
  'tools',
  'response_format',
  'stream',
];

const CAPABILITIES = { workspace: false, jsonSchema: false, tools: true } as const;

function validateParams(params: Readonly<Record<string, unknown>>): string | undefined {
  const reserved = RESERVED_PARAMS.find((key) => Object.hasOwn(params, key));
  return reserved === undefined
    ? undefined
    : `"${reserved}" is set by the worker`;
}

interface RunContext {
  readonly client: OpenAI;
  secret(): string;
}

interface ModelToolCall {
  id: string;
  name: string;
  arguments: string;
}

function finishReasonOf(
  completion: ChatCompletion,
): ChatCompletion.Choice['finish_reason'] | undefined {
  const choice = completion.choices[0];
  if (!isPresent(choice))
    return;
  return choice.finish_reason;
}

function assertNotTruncated(completion: ChatCompletion): void {
  if (finishReasonOf(completion) !== 'length')
    return;
  throw new LlmError('truncated', 'LLM output truncated: finish_reason length');
}

export function createOpenAiRunner(options: OpenAiRunnerOptions): LlmRunner {
  let lastKey = '';
  const fetchOption = isPresent(options.fetch)
    ? { fetch: options.fetch }
    : {};
  const client = new OpenAI({
    baseURL: options.baseUrl.trim().replace(/\/+$/, ''),
    apiKey: async () => {
      const key = options.apiKey.read();
      lastKey = key;
      return key;
    },
    maxRetries: 0,
    ...fetchOption,
  });
  const context: RunContext = {
    client,
    secret: () => lastKey,
  };

  return {
    name: 'openai',
    version: SDK_VERSION,
    capabilities: CAPABILITIES,
    validateParams,
    run: (task) => runTask(context, task),
  };
}

async function runTask(context: RunContext, task: LlmTask): Promise<LlmOutcome> {
  if (task.signal.aborted)
    throw new LlmError('aborted', 'request aborted before start');

  const jsonMode = { on: task.output.type === 'json' };
  const messages: Array<Record<string, unknown>> = task.messages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
  let usage: TokenUsage | undefined;

  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    const tools = listedTools(task);
    const completion = await complete(context, task, messages, jsonMode, tools);
    usage = addUsage(usage, completion.usage);
    const message = firstMessage(completion);
    assertNotTruncated(completion);
    if (hasRefusal(message))
      throw new LlmError('refused', 'LLM rejected model: status code 200');

    const calls = readToolCalls(message);
    if (calls.length === 0)
      return outcome(contentText(message['content']), usage);

    const catalog = task.tools;
    if (!catalog)
      throw new LlmError('output', 'LLM returned tool calls but no tools are configured');
    if (tools.length === 0)
      throw new LlmError('output', 'LLM returned tool calls but no tools are configured');
    if (round === MAX_TOOL_ROUNDS)
      throw new LlmError('output', `LLM tool calls exceeded ${String(MAX_TOOL_ROUNDS)} rounds`);

    messages.push(assistantEcho(message, calls));
    for (const call of calls)
      messages.push({
        role: 'tool',
        tool_call_id: call.id,
        content: await runTool(catalog, call, context.secret()),
      });
  }

  return outcome('', usage);
}

async function complete(
  context: RunContext,
  task: LlmTask,
  messages: ReadonlyArray<Record<string, unknown>>,
  jsonMode: { on: boolean },
  tools: readonly WorkerToolDefinition[],
): Promise<ChatCompletion> {
  try {
    return await post(context, task, requestBody(task, messages, jsonMode.on, tools));
  } catch (error) {
    if (!isResponseFormatRejection(error, jsonMode.on))
      throw mapError(context, task, error);
    jsonMode.on = false;
  }
  try {
    return await post(context, task, requestBody(task, messages, false, tools));
  } catch (error) {
    throw mapError(context, task, error);
  }
}

function isResponseFormatRejection(error: unknown, jsonMode: boolean): boolean {
  return (
    jsonMode && error instanceof OpenAI.BadRequestError && error.message.includes('response_format')
  );
}

function mapError(context: RunContext, task: LlmTask, error: unknown): LlmError {
  return toLlmError(error, { secret: context.secret(), aborted: task.signal.aborted });
}

async function post(
  context: RunContext,
  task: LlmTask,
  body: Record<string, unknown>,
): Promise<ChatCompletion> {
  const timeout = Math.max(1, task.deadlineAt.getTime() - Date.now());
  // Pack params and tools are sent as-is; the SDK param type does not list them all.
  return context.client.chat.completions.create(
    body as unknown as ChatCompletionCreateParamsNonStreaming,
    { signal: task.signal, timeout },
  );
}

function requestBody(
  task: LlmTask,
  messages: ReadonlyArray<Record<string, unknown>>,
  jsonMode: boolean,
  tools: readonly WorkerToolDefinition[],
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    ...task.params,
    model: task.model,
    messages: [...messages],
  };
  if (jsonMode)
    body['response_format'] = { type: 'json_object' };
  if (tools.length > 0)
    body['tools'] = tools.map(toolDefinition);
  return body;
}

function toolDefinition(tool: WorkerToolDefinition): Record<string, unknown> {
  return {
    type: 'function',
    function: {
      name: tool.name,
      description: tool.description,
      parameters: tool.inputSchema,
    },
  };
}

function listedTools(task: LlmTask): readonly WorkerToolDefinition[] {
  const catalog = task.tools;
  if (!catalog)
    return [];
  return catalog.list();
}

function outcome(text: string, usage: TokenUsage | undefined): LlmOutcome {
  if (!isPresent(usage))
    return { text };
  return { text, usage };
}

function addUsage(
  total: TokenUsage | undefined,
  usage: ChatCompletion['usage'],
): TokenUsage | undefined {
  if (!isPresent(usage))
    return total;
  const next: TokenUsage = {
    inputTokens: (total?.inputTokens ?? 0) + usage.prompt_tokens,
    outputTokens: (total?.outputTokens ?? 0) + usage.completion_tokens,
    totalTokens: (total?.totalTokens ?? 0) + usage.total_tokens,
  };
  const cached = usage.prompt_tokens_details?.cached_tokens;
  const priorCached = total?.cacheReadTokens;
  const includeCached = isPresent(cached) || isPresent(priorCached);
  if (includeCached)
    next.cacheReadTokens = (priorCached ?? 0) + (cached ?? 0);
  const reasoning = usage.completion_tokens_details?.reasoning_tokens;
  const priorReasoning = total?.reasoningTokens;
  const includeReasoning = isPresent(reasoning) || isPresent(priorReasoning);
  if (includeReasoning)
    next.reasoningTokens = (priorReasoning ?? 0) + (reasoning ?? 0);
  return next;
}

function firstMessage(completion: ChatCompletion): Record<string, unknown> {
  const choices = completion.choices;
  const noChoices = !Array.isArray(choices) || choices.length === 0;
  if (noChoices)
    throw new LlmError('output', 'LLM response has no choices');
  const first = choices[0];
  if (!isPresent(first))
    throw new LlmError('output', 'LLM response has no choices');
  const message: unknown = first.message;
  if (!isNonNullObject(message))
    throw new LlmError('output', 'LLM response has no choices');
  return message;
}

/** Arrays count as objects in a chat message. Shared `isRecord` rejects them. */
function isNonNullObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasRefusal(message: Record<string, unknown>): boolean {
  const refusal = message['refusal'];
  return typeof refusal === 'string' && refusal.trim() !== '';
}

async function runTool(
  catalog: WorkerToolCatalog,
  call: ModelToolCall,
  secret: string,
): Promise<string> {
  let args: unknown;
  try {
    args = call.arguments.trim() === ''
      ? {}
      : JSON.parse(call.arguments);
  } catch {
    return 'Tool error: arguments are not JSON';
  }

  try {
    return truncate(await catalog.call(call.name, args), TOOL_RESULT_MAX);
  } catch (cause) {
    const message = cause instanceof Error
      ? cause.message
      : String(cause);
    return truncate(`Tool error: ${redactSecrets(message, [secret])}`, TOOL_RESULT_MAX);
  }
}

// Ported verbatim from the retired HTTP chat engine.

function truncate(value: string, max: number): string {
  return value.length > max
    ? value.slice(0, max)
    : value;
}

function readToolCalls(message: Record<string, unknown>): ModelToolCall[] {
  const raw = message['tool_calls'];

  if (!Array.isArray(raw) || raw.length === 0)
    return [];

  const calls: ModelToolCall[] = [];

  for (const item of raw) {
    if (typeof item !== 'object' || item === null)
      continue;

    const record = item as Record<string, unknown>;
    const fn = record['function'];

    if (typeof fn !== 'object' || !fn)
      continue;

    const name = (fn as Record<string, unknown>)['name'];
    const args = (fn as Record<string, unknown>)['arguments'];

    if (typeof name !== 'string' || name === '')
      continue;

    const id =
      typeof record['id'] === 'string' && record['id'] !== ''
        ? record['id']
        : `call_${String(calls.length)}`;
    calls.push({
      id,
      name,
      arguments: typeof args === 'string'
        ? args
        : JSON.stringify(args ?? {}),
    });
  }

  return calls;
}

function assistantEcho(
  message: Record<string, unknown>,
  calls: readonly ModelToolCall[],
): Record<string, unknown> {
  const text = contentText(message['content']);
  return {
    role: 'assistant',
    content: text === ''
      ? null
      : text,
    tool_calls: calls.map((call) => ({
      id: call.id,
      type: 'function',
      function: { name: call.name, arguments: call.arguments },
    })),
  };
}

function contentText(content: unknown): string {
  if (typeof content === 'string')
    return content;

  if (!Array.isArray(content))
    return '';

  const parts: string[] = [];
  for (const part of content) {
    if (typeof part !== 'object' || part === null)
      continue;

    const text = (part as Record<string, unknown>)['text'];

    if (typeof text === 'string')
      parts.push(text);
  }
  return parts.join('');
}
