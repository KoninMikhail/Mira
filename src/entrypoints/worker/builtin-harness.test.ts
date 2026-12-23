/** The built-in harness in the repository loads and keeps today's system strings. */
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { readHarnessTree } from '../../adapters/harness/fs/index.ts';
import { sampleDescribeCommand, sampleReplyCommand } from '../../contracts/worker/fixtures.ts';
import { renderAssistantPrompt } from '../../worker/handlers/render-assistant-prompt.ts';
import { renderReviewPrompt } from '../../worker/handlers/review/index.ts';
import { buildHarnessCatalog } from '../../worker/harness/index.ts';
import { promptMrView } from '../../worker/shared/index.ts';

const BUILTIN_DIR = path.resolve('harness');

test('API, CLI and example packs use the same intent classifier', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  const classifier = pack.files['prompts/intent.md'];
  assert.ok(classifier?.includes('pipeline_status'));
  for (const dir of [
    'deploy/cli-workers/claude',
    'deploy/cli-workers/codex',
    'deploy/cli-workers/cursor',
    'deploy/cli-workers/opencode',
    'examples/cli-claude-code',
  ]) {
    const catalog = buildHarnessCatalog(await readHarnessTree(path.resolve(dir, 'harness')));
    assert.equal(catalog.forModel('any-model').files['prompts/intent.md'], classifier);
  }
});

test('a targeted fix check gets the thread, current SHA and limits on side effects', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  const view = promptMrView(sampleReplyCommand(), undefined);
  const prompt = renderAssistantPrompt(
    pack.files['prompts/assistant.md'],
    view,
    {
      chatKind: 'thread',
      userMessage: '@mira проверь моё исправление',
      thread: [{ role: 'user', body: 'Null check in src/a.ts:42', author: 'alice' }],
    },
    [],
  );
  assert.ok(prompt.includes('Null check in src/a.ts:42'));
  assert.ok(prompt.includes('@mira проверь моё исправление'));
  assert.ok(prompt.includes(`актуальным кодом на \`${view.headSha}\``));
  assert.ok(prompt.includes('Не закрывай тред, не меняй код и не ставь Approve'));
  assert.ok(prompt.includes('Не проводи полное ревью'));
});

test('description rewrites and both review modes receive the original author context', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  const command = sampleDescribeCommand();
  const description = 'Keep v1 compatible.\nCloses #123\n- [ ] Verify {{legacy}}';
  const view = { ...promptMrView(command, undefined), description };
  const prompt = renderAssistantPrompt(
    pack.files['prompts/assistant.md'],
    view,
    {
      chatKind: 'rewrite-description',
      userMessage: '@mira describe',
      thread: [],
    },
    [],
  );
  assert.ok(prompt.includes(description));
  assert.match(
    prompt,
    /## Зачем.*## Что изменилось.*## Как проверить.*## Важные детали.*## Связанные задачи/s,
  );
  assert.ok(prompt.includes('условия → действие → наблюдаемый результат'));
  for (const file of ['prompts/review.md', 'prompts/review-agent.md'] as const) {
    const template = pack.files[file];
    assert.ok(template);
    const review = renderReviewPrompt(template, { ...view, diff: '' }, []);
    assert.ok(review.includes(description));
    assert.match(review, /acceptance criteria/);
    assert.match(review, /concrete mismatch supported by the diff/);
  }
});

test('built-in harness loads with a default pack', async () => {
  const catalog = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR));
  assert.equal(catalog.defaultPack, 'default');
  const pack = catalog.forModel('any-model');
  assert.equal(pack.name, 'default');
  assert.deepEqual(pack.review, {
    maxChunkTokens: 60_000,
    estimate: 'bytes',
    attempts: 2,
    mode: 'chunked',
  });
  assert.deepEqual(pack.repoRules, { maxBytes: 49_152 });
});

test('built-in system files keep the previous system strings', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  assert.equal(
    pack.files['system/review.md'].trim(),
    'You have no file system and no tools. A review is one JSON object.',
  );
  assert.equal(
    pack.files['system/assistant.md'].trim(),
    'You have no file system and no tools. Reply with comment text only.',
  );
  assert.equal(
    pack.files['system/review-tools.md'].trim(),
    'You may call tools for external context, such as a task. A review is still one JSON object, with no tool calls in the final answer.',
  );
  assert.equal(
    pack.files['system/assistant-tools.md'].trim(),
    'You may call tools for external context, such as a task. Reply with comment text only, with no tool calls in the final answer.',
  );
});

test('built-in deepseek pack routes both official models', async () => {
  const catalog = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR));
  const defaults = catalog.forModel('any-model');
  const systemFiles = [
    'system/review.md',
    'system/assistant.md',
    'system/review-tools.md',
    'system/assistant-tools.md',
  ] as const;
  for (const model of ['deepseek-flash', 'deepseek-v4-pro']) {
    const pack = catalog.forModel(model);
    assert.equal(pack.name, 'deepseek');
    assert.deepEqual(pack.engines, ['openai']);
    assert.deepEqual(pack.params, {
      thinking: { type: 'enabled' },
      reasoning_effort: 'high',
      max_tokens: 65536,
    });
    for (const file of systemFiles) assert.equal(pack.files[file], defaults.files[file]);
  }
});

test('built-in default pack ships both agent files and stays chunked', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  assert.equal(pack.review.mode, 'chunked');
  const prompt = pack.files['prompts/review-agent.md'];
  const system = pack.files['system/review-agent.md'];
  assert.equal(typeof system, 'string');
  assert.equal(typeof prompt, 'string');
  assert.ok(prompt?.includes('{{mr.base_sha}}'));
  assert.equal(prompt?.includes('The diff is available locally'), false);
});

test('built-in prompts have no stack profile placeholder', async () => {
  const pack = buildHarnessCatalog(await readHarnessTree(BUILTIN_DIR)).forModel('any-model');
  assert.equal(pack.files['prompts/review.md'].includes('profile_guidance'), false);
  assert.equal(pack.files['prompts/assistant.md'].includes('profile_guidance'), false);
  assert.ok(pack.files['prompts/review.md'].includes('{{mr.title}}'));
  assert.ok(pack.files['prompts/assistant.md'].includes('{{chat.user_message}}'));
});
