# Phase 5 spec: describe and reply handlers

**Requirements:** DSC-01, RPL-01 · **Depends on:** Phase 3 (and 04-02 for shared rendering) · **Changes live behavior:** no

## Goal

The worker executes `describe` (rewrite the MR description) and `reply`
(answer a user in a thread or at the MR root) with the same prompt and the
same posted text as `src/core/assistant/handle-note.ts` today.

## Deliverables

1. `src/worker/handlers/assistant-prompt.ts` — shared assistant prompt composition (both kinds use `prompts/assistant.v1.md`).
2. `src/worker/handlers/describe/handle-describe.ts` — `createDescribeHandler()`, `unwrapDescription()`.
3. `src/worker/handlers/reply/handle-reply.ts` — `createReplyHandler()`, `formatCiSection()`.
4. Both registered in the worker entrypoint.
5. Parity test for the assistant prompt in `src/entrypoints/parity/assistant-parity.test.ts`.

## Behavior: assistant prompt (shared)

```ts
export interface AssistantPromptInput {
  chatKind: 'rewrite-description' | 'thread' | 'root';
  userMessage: string;
  thread: readonly ThreadMessage[];
}
export function renderAssistantPrompt(template: string, view: PromptMrView, input: AssistantPromptInput, ignoredGlobs: readonly string[], profileGuidance: string): string;
// = renderTemplate(template, { ...mrValues(view, ignoredGlobs, profileGuidance), 'chat.kind': input.chatKind, 'chat.user_message': input.userMessage, 'chat.thread': formatThread(input.thread) })
export async function runAssistant(ctx: HandlerContext<DescribeCommand | ReplyCommand>, input: AssistantPromptInput, extraTail: string): Promise<{ text: string; usage?: TokenUsage; promptRevision: string }>;
```

`runAssistant` steps:

1. `diff = await workspace.diff()`, `rules = await workspace.readRules()`.
2. `template = prompts.template('assistant')`, `guidance = prompts.profileGuidance(policy.profile)`, `promptRevision = guidanceRevision(guidance, template)`.
3. `user = renderAssistantPrompt(template.body, promptMrView(command, undefined), input, policy.ignoredGlobs, guidance?.body ?? '') + '\n\n# Unified diff\n' + diff + extraTail + rules`.
4. `system = tools usable ? ASSISTANT_SYSTEM_TOOLS : ASSISTANT_SYSTEM` (same "tools usable" rule as the review handler).
5. One `llm.run` with `output: { type: 'text' }` (no retry, as legacy `reply`). Return `text.trim()`.

## Behavior: describe

`kind: 'describe'`, `needsWorkspace: true`.

1. `input = { chatKind: 'rewrite-description', userMessage: payload.request.body, thread: payload.thread }`, `extraTail = ''`.
2. `{ text } = await runAssistant(...)`.
3. `text === ''` → `HandlerFailure({ class: 'permanent', code: 'output', message: 'LLM assistant reply was empty' })`.
4. `description = unwrapDescription(text)` (verbatim copy). `''` → `HandlerFailure` permanent/output `rewritten description was empty`.
5. Return `{ output: { description }, degradations: [], usage, promptRevision }`.

The confirmation note (`DESCRIPTION_UPDATED_REPLY`) and the `REPLY_MARKER` prefix stay in `core` (Phase 6). The worker never posts.

## Behavior: reply

`kind: 'reply'`, `needsWorkspace: true`.

1. `input = { chatKind: payload.channel, userMessage: payload.question.body, thread: payload.thread }`.
2. `extraTail = formatCiSection(payload.ci)`:
   - `undefined` → `''`;
   - otherwise `'\n\n# CI status\n' + status line + failures`, where the status line and failures are the same strings the review prompt uses for
     `{{ci.status}}` and `{{ci.failures}}` (reuse the review prompt's private helpers by moving them to `src/worker/shared/ci-text.ts`).
   This is the deliberate improvement noted in the roadmap: `core` does not send `ci` for `reply` until it chooses to (Phase 6 sends none), so posted text is unchanged at cutover.
3. `text === ''` → `HandlerFailure` permanent/output `LLM assistant reply was empty`.
4. Return `{ output: { body: text }, degradations: [], usage, promptRevision }`.

## Out of scope

- Classifying notes, building threads, posting, dry-run (`core`).
- Splitting `assistant.v1.md` into two files (not simpler today: both kinds share every placeholder).

## Acceptance

- Unit tests with `FakeLlmRunner` for both handlers (plans 05-01, 05-02).
- Parity test: for the same view, thread, and user message, `renderAssistantPrompt` equals legacy `renderAssistantPrompt` (adapter `render-prompt.ts`) on the real `prompts/assistant.v1.md`.
- `npm run typecheck`, `npm run lint`, `npm test` green.

## Plans

- [x] [05-01](./05-01-PLAN.md) — shared assistant prompt and describe handler
- [x] [05-02](./05-02-PLAN.md) — reply handler with optional CI section, worker registration
