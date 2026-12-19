/**
 * Anthropic Messages API runner. One client per runner, key read on every
 * request, no SDK retries, and an explicit timeout so long outputs stay
 * non-streaming.
 */
import { createRequire } from 'node:module';

import Anthropic from '@anthropic-ai/sdk';

import type { TokenUsage } from '../../../contracts/worker/index.ts';
import { isPresent, isRecord } from '../../../shared/lib/guards/index.ts';
import {
  LlmError,
  type LlmMessage,
  type LlmOutcome,
  type LlmRunner,
  type LlmTask,
} from '../../../worker/ports/llm.ts';
import type { WorkerToolCatalog, WorkerToolDefinition } from '../../../worker/ports/tools.ts';
import { redactSecrets } from '../redact.ts';
import type { SecretSource } from '../secret-source.ts';
import { ANTHROPIC_DEFAULT_BASE_URL } from './anthropic-default-base-url.ts';
import { ANTHROPIC_MAX_TOKENS } from './anthropic-max-tokens.ts';
import type { AnthropicRunnerOptions } from './anthropic-runner-options.ts';
import { KeyReadError } from './key-read-error.ts';
import { toLlmError } from './to-llm-error.ts';

const MAX_TOOL_ROUNDS = 8;
const TOOL_RESULT_MAX = 32 * 1024;

const version: string = createRequire(import.meta.url)('@anthropic-ai/sdk/package.json').version;

const RESERVED_PARAMS: readonly string[] = [
  'model',
  'messages',
  'system',
  'tools',
  'output_config',
  'stream',
];

const CAPABILITIES = { workspace: false, jsonSchema: true, tools: true } as const;

function validateParams(params: Readonly<Record<string, unknown>>): string | undefined {
  const reserved = RESERVED_PARAMS.find((key) => Object.hasOwn(params, key));
  return reserved === undefined
    ? undefined
    : `"${reserved}" is set by the worker`;
}

interface ConversationMessage {
  role: 'user' | 'assistant';
  content: unknown;
}

interface SplitMessages {
  system: string | undefined;
  messages: ConversationMessage[];
}

export function createAnthropicRunner(options: AnthropicRunnerOptions): LlmRunner {
  let lastKey = '';
  const fetchOption = isPresent(options.fetch)
    ? { fetch: options.fetch }
    : {};
  const client = new Anthropic({
    apiKey: async () =>
      readKey(options.apiKey, (key) => {
        lastKey = key;
      }),
    baseURL: (options.baseUrl ?? ANTHROPIC_DEFAULT_BASE_URL).trim().replace(/\/+$/, ''),
    maxRetries: 0,
    logLevel: 'warn',
    ...fetchOption,
  });

  return {
    name: 'anthropic',
    version,
    capabilities: CAPABILITIES,
    validateParams,
    run: (task) => runTask(client, task, () => lastKey),
  };
}

function readKey(source: SecretSource, remember: (key: string) => void): string {
  let key: string;
  try {
    key = source.read();
  } catch (error) {
    throw new KeyReadError(error instanceof Error
      ? error.message
      : String(error), {
      cause: error,
    });
  }
  remember(key);
  return key;
}

interface Attempt {
  client: Anthropic;
  task: LlmTask;
  split: SplitMessages;
  schema: Record<string, unknown> | undefined;
  secret: () => string;
  useSchema: boolean;
  tools: readonly WorkerToolDefinition[];
}

interface ToolUseCall {
  id: string;
  name: string;
  input: unknown;
}

async function runTask(
  client: Anthropic,
  task: LlmTask,
  secret: () => string,
): Promise<LlmOutcome> {
  if (task.signal.aborted)
    throw new LlmError('aborted', 'request aborted before start');
  const split = splitMessages(task.messages);
  const schema = task.output.type === 'json'
    ? task.output.schema
    : undefined;
  const tools = task.tools?.list() ?? [];
  const attempt: Attempt = {
    client,
    task,
    split,
    schema,
    secret,
    useSchema: isPresent(schema),
    tools,
  };
  let usage: TokenUsage | undefined;
  for (let round = 0; round <= MAX_TOOL_ROUNDS; round += 1) {
    if (task.signal.aborted)
      throw new LlmError('aborted', 'request aborted before start');
    const response = await createMessage(attempt);
    const content: unknown = response.content;
    if (!Array.isArray(content))
      throw new LlmError('output', 'LLM response has no content');
    usage = addUsage(usage, response.usage);
    assertStopReason(response);
    const calls = toolUses(content);
    if (calls.length === 0)
      return outcome(textOf(content), usage);
    if (tools.length === 0)
      throw new LlmError('output', 'LLM returned tool calls but no tools are configured');
    if (round === MAX_TOOL_ROUNDS)
      throw new LlmError('output', `LLM tool calls exceeded ${String(MAX_TOOL_ROUNDS)} rounds`);
    const catalog = task.tools;
    if (!isPresent(catalog))
      throw new LlmError('output', 'LLM returned tool calls but no tools are configured');
    split.messages.push({ role: 'assistant', content });
    split.messages.push({ role: 'user', content: await toolResults(catalog, calls, secret()) });
  }
  throw new LlmError('output', `LLM tool calls exceeded ${String(MAX_TOOL_ROUNDS)} rounds`);
}

async function createMessage(attempt: Attempt): Promise<Anthropic.Message> {
  const schema = attempt.useSchema
    ? attempt.schema
    : undefined;
  try {
    return await post(
      attempt.client,
      attempt.task,
      requestBody(attempt.task, attempt.split, schema, attempt.tools),
    );
  } catch (error) {
    const fallback = isOutputConfigFallback(error, attempt.useSchema);
    if (!fallback)
      throw mapError(attempt.task, attempt.secret, error);
    attempt.useSchema = false;
    try {
      return await post(
        attempt.client,
        attempt.task,
        requestBody(attempt.task, attempt.split, undefined, attempt.tools),
      );
    } catch (retryError) {
      throw mapError(attempt.task, attempt.secret, retryError);
    }
  }
}

function isOutputConfigFallback(error: unknown, useSchema: boolean): boolean {
  return (
    useSchema
    && error instanceof Anthropic.APIError
    && error.status === 400
    && error.message.includes('output_config')
  );
}

function mapError(task: LlmTask, secret: () => string, error: unknown): LlmError {
  if (error instanceof LlmError)
    return error;
  return toLlmError(error, { secret: secret(), aborted: task.signal.aborted });
}

async function post(
  client: Anthropic,
  task: LlmTask,
  body: Record<string, unknown>,
): Promise<Anthropic.Message> {
  const timeout = Math.max(1, task.deadlineAt.getTime() - Date.now());
  // The body is built from LlmTask; keys follow MessageCreateParamsBase.
  return client.messages.create(body as unknown as Anthropic.MessageCreateParamsNonStreaming, {
    signal: task.signal,
    timeout,
  });
}

function requestBody(
  task: LlmTask,
  split: SplitMessages,
  schema: Record<string, unknown> | undefined,
  tools: readonly WorkerToolDefinition[],
): Record<string, unknown> {
  const body: Record<string, unknown> = {
    max_tokens: ANTHROPIC_MAX_TOKENS,
    ...task.params,
    model: task.model,
    messages: split.messages,
  };
  if (isPresent(split.system))
    body['system'] = split.system;
  if (isPresent(schema))
    body['output_config'] = { format: { type: 'json_schema', schema } };
  if (tools.length > 0)
    body['tools'] = tools.map(toolDefinition);
  return body;
}

function toolDefinition(tool: WorkerToolDefinition): Record<string, unknown> {
  return {
    name: tool.name,
    description: tool.description,
    input_schema: tool.inputSchema,
  };
}

function splitMessages(messages: readonly LlmMessage[]): SplitMessages {
  const systemParts: string[] = [];
  const conversation: ConversationMessage[] = [];
  for (const message of messages) {
    if (message.role === 'system') {
      systemParts.push(message.content);
      continue;
    }
    conversation.push({ role: message.role, content: message.content });
  }
  if (conversation.length === 0)
    throw new LlmError('internal', 'LLM task has no user or assistant message');
  return {
    system: systemParts.length > 0
      ? systemParts.join('\n\n')
      : undefined,
    messages: conversation,
  };
}

async function toolResults(
  catalog: WorkerToolCatalog,
  calls: readonly ToolUseCall[],
  secret: string,
): Promise<Array<Record<string, unknown>>> {
  const results: Array<Record<string, unknown>> = [];
  for (const call of calls) {
    const result = await runTool(catalog, call, secret);
    const block: Record<string, unknown> = {
      type: 'tool_result',
      tool_use_id: call.id,
      content: result.content,
    };
    if (result.isError)
      block['is_error'] = true;
    results.push(block);
  }
  return results;
}

async function runTool(
  catalog: WorkerToolCatalog,
  call: ToolUseCall,
  secret: string,
): Promise<{ content: string; isError: boolean }> {
  try {
    const content = truncate(await catalog.call(call.name, call.input), TOOL_RESULT_MAX);
    return { content, isError: false };
  } catch (cause) {
    const message = cause instanceof Error
      ? cause.message
      : String(cause);
    return {
      content: truncate(`Tool error: ${redactSecrets(message, [secret])}`, TOOL_RESULT_MAX),
      isError: true,
    };
  }
}

function toolUses(content: readonly unknown[]): ToolUseCall[] {
  const calls: ToolUseCall[] = [];
  for (const block of content) {
    if (!isRecord(block) || block['type'] !== 'tool_use')
      continue;
    const id = block['id'];
    const name = block['name'];
    calls.push({
      id: typeof id === 'string'
        ? id
        : '',
      name: typeof name === 'string'
        ? name
        : '',
      input: block['input'],
    });
  }
  return calls;
}

function assertStopReason(response: Anthropic.Message): void {
  switch (response.stop_reason) {
    case 'refusal': {
      throw new LlmError('refused', refusalMessage(response.stop_details));
    }
    case 'max_tokens':
    case 'model_context_window_exceeded': {
      throw new LlmError('truncated', `LLM output truncated: stop_reason ${response.stop_reason}`);
    }
    case 'pause_turn': {
      throw new LlmError('output', 'LLM paused the turn: stop_reason pause_turn');
    }
    default: {
      break;
    }
  }
}

function refusalMessage(details: Anthropic.RefusalStopDetails | null): string {
  const base = 'LLM refused the request: stop_reason refusal';
  const category = details?.category;
  if (typeof category === 'string')
    return `${base} (category ${category})`;
  return base;
}

function textOf(content: readonly unknown[]): string {
  const parts: string[] = [];
  for (const block of content) {
    if (!isRecord(block) || block['type'] !== 'text')
      continue;
    const text = block['text'];
    if (typeof text === 'string')
      parts.push(text);
  }
  return parts.join('');
}

function outcome(text: string, usage: TokenUsage | undefined): LlmOutcome {
  if (!isPresent(usage))
    return { text };
  return { text, usage };
}

function addUsage(total: TokenUsage | undefined, raw: unknown): TokenUsage | undefined {
  const next = toTokenUsage(raw);
  if (!isPresent(next))
    return total;
  if (!isPresent(total))
    return next;
  const summed: TokenUsage = {
    inputTokens: total.inputTokens + next.inputTokens,
    outputTokens: total.outputTokens + next.outputTokens,
    totalTokens: total.totalTokens + next.totalTokens,
  };
  assignSum(summed, 'cacheReadTokens', total.cacheReadTokens, next.cacheReadTokens);
  assignSum(summed, 'cacheWriteTokens', total.cacheWriteTokens, next.cacheWriteTokens);
  assignSum(summed, 'reasoningTokens', total.reasoningTokens, next.reasoningTokens);
  return summed;
}

function toTokenUsage(raw: unknown): TokenUsage | undefined {
  if (!isRecord(raw))
    return undefined;
  const cacheRead = optionalNumber(raw['cache_read_input_tokens']);
  const cacheWrite = optionalNumber(raw['cache_creation_input_tokens']);
  const inputTokens =
    (optionalNumber(raw['input_tokens']) ?? 0) + (cacheWrite ?? 0) + (cacheRead ?? 0);
  const outputTokens = optionalNumber(raw['output_tokens']) ?? 0;
  const details = raw['output_tokens_details'];
  const reasoning = isRecord(details)
    ? optionalNumber(details['thinking_tokens'])
    : undefined;
  const usage: TokenUsage = {
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
  };
  if (isPresent(cacheRead))
    usage.cacheReadTokens = cacheRead;
  if (isPresent(cacheWrite))
    usage.cacheWriteTokens = cacheWrite;
  if (isPresent(reasoning))
    usage.reasoningTokens = reasoning;
  return usage;
}

function assignSum(
  target: TokenUsage,
  key: 'cacheReadTokens' | 'cacheWriteTokens' | 'reasoningTokens',
  left: number | undefined,
  right: number | undefined,
): void {
  const missing = !isPresent(left) && !isPresent(right);
  if (missing)
    return;
  target[key] = (left ?? 0) + (right ?? 0);
}

function optionalNumber(value: unknown): number | undefined {
  if (typeof value === 'number')
    return value;
  return undefined;
}

function truncate(value: string, max: number): string {
  return value.length > max
    ? value.slice(0, max)
    : value;
}
