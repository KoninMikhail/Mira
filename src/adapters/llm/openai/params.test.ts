/** OpenAI runner pack params: request body, truncation, and reserved keys. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { LlmError, type LlmMessage, type LlmTask } from '../../../worker/ports/llm.ts';
import { chatReply, OpenAiFake } from '../contract/index.ts';
import type { SecretSource } from '../secret-source.ts';
import { createOpenAiRunner } from './create-open-ai-runner.ts';

const BASE_URL = 'https://llm.test/v1';
const SECRET = 'sk-secret-1';

const MESSAGES: LlmMessage[] = [
  { role: 'system', content: 'sys' },
  { role: 'user', content: 'hi' },
];

function task(overrides: Partial<LlmTask> = {}): LlmTask {
  return {
    model: 'contract-model',
    messages: MESSAGES,
    output: { type: 'text' },
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 30_000),
    ...overrides,
  };
}

function keySource(read: () => string): SecretSource {
  return { read };
}

function runner(fake: OpenAiFake = new OpenAiFake([])) {
  return createOpenAiRunner({
    baseUrl: BASE_URL,
    apiKey: keySource(() => SECRET),
    fetch: fake.fetch,
  });
}

function bodyOf(fake: OpenAiFake, index: number): Record<string, unknown> {
  const request = fake.requests[index];
  assert.ok(request);
  return request.body;
}

test('pack params are copied into the request body', async () => {
  const fake = new OpenAiFake([chatReply('hello')]);
  await runner(fake).run(task({ params: { temperature: 0.1 } }));
  const body = bodyOf(fake, 0);
  assert.equal(body['temperature'], 0.1);
  assert.equal(body['model'], 'contract-model');
  assert.deepEqual(body['messages'], MESSAGES);
});

test('thinking params sit beside json response_format', async () => {
  const fake = new OpenAiFake([chatReply('{"ok":true}')]);
  await runner(fake).run(
    task({
      params: { thinking: { type: 'enabled' }, reasoning_effort: 'high', max_tokens: 65536 },
      output: { type: 'json', schemaName: 'review' },
    }),
  );
  const body = bodyOf(fake, 0);
  assert.deepEqual(body['thinking'], { type: 'enabled' });
  assert.equal(body['reasoning_effort'], 'high');
  assert.equal(body['max_tokens'], 65536);
  assert.deepEqual(body['response_format'], { type: 'json_object' });
});

test('a request without params sends only model and messages', async () => {
  const fake = new OpenAiFake([chatReply('hello')]);
  await runner(fake).run(task());
  assert.deepEqual(Object.keys(bodyOf(fake, 0)).sort(), ['messages', 'model']);
});

test('finish_reason length is truncated for gpt-test', async () => {
  const fake = new OpenAiFake([chatReply('partial', { finishReason: 'length' })]);
  await assert.rejects(
    () => runner(fake).run(task({ model: 'gpt-test' })),
    (error: unknown) => {
      assert.ok(error instanceof LlmError);
      assert.equal(error.code, 'truncated');
      return true;
    },
  );
});

test('validateParams rejects reserved keys in declaration order', () => {
  const check = runner().validateParams;
  assert.equal(typeof check, 'function');
  assert.equal(check?.({ temperature: 0.1 }), undefined);
  assert.equal(check?.({ model: 'x' }), '"model" is set by the worker');
  assert.equal(check?.({ stream: true }), '"stream" is set by the worker');
  assert.equal(check?.({ messages: [], model: 'x' }), '"model" is set by the worker');
});
