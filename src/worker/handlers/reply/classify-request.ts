import {
  CHAT_INTENTS,
  type IntentDecision,
  type ReplyCommand,
  type TokenUsage,
} from '../../../contracts/worker/index.ts';
import { isRecord } from '../../../shared/lib/guards/index.ts';
import type { HandlerContext } from '../../runtime/index.ts';

function parseDecision(text: string): IntentDecision | undefined {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return undefined;
  }
  if (!isRecord(value))
    return undefined;
  const mode = value['mode'];
  const intent = CHAT_INTENTS.find((name) => name === value['intent']);
  const valid = intent && (mode === 'ask' || mode === 'run') && Object.keys(value).length === 2;
  if (!valid)
    return undefined;
  return { intent, mode };
}

/** Separate call: no tools, checkout access, repository instructions or diff. */
export async function classifyRequest(ctx: HandlerContext<ReplyCommand>): Promise<{
  decision?: IntentDecision;
  usage?: TokenUsage;
}> {
  const { payload, model } = ctx.command;
  const system = ctx.harness.files['prompts/intent.md'];
  if (!payload.routing || !system)
    return {};
  const content = JSON.stringify({
    ...payload.routing,
    history: payload.thread.slice(-4).map(({ role, body }) => ({ role, body: body.slice(0, 400) })),
    question: payload.question.body,
  });
  const result = await ctx.llm.run({
    model,
    messages: [
      { role: 'system', content: system },
      { role: 'user', content },
    ],
    signal: ctx.signal,
    deadlineAt: ctx.deadlineAt,
    output: { type: 'text' },
    params: ctx.harness.params,
    ...(ctx.harness.homeDir && { homeDir: ctx.harness.homeDir }),
  });
  const decision = parseDecision(result.text);
  return { ...(decision && { decision }), ...(result.usage && { usage: result.usage }) };
}
