/**
 * Golden review results: the worker review handler matches the frozen expected
 * output and request count for each case.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import { test } from 'node:test';

import { readHarnessTree } from '../../adapters/harness/fs/index.ts';
import { chatReply, errorReply, OpenAiFake } from '../../adapters/llm/contract/index.ts';
import { createOpenAiRunner } from '../../adapters/llm/openai/index.ts';
import { sampleReviewCommand } from '../../contracts/worker/fixtures.ts';
import type { ReviewCommand, ReviewResult } from '../../contracts/worker/index.ts';
import { createReviewHandler } from '../../worker/handlers/index.ts';
import { buildHarnessCatalog } from '../../worker/harness/index.ts';
import type { HandlerContext } from '../../worker/runtime/handler.ts';
import {
  FakeClock as WorkerClock,
  FakeWorkspace,
  silentLogger,
} from '../../worker/testing/fakes.ts';
import { REVIEW_CASES, type ModelReply, type ReviewCase } from './fixtures/review-cases.ts';

function workerReply(reply: string | ModelReply): ReturnType<typeof chatReply> {
  if (typeof reply === 'string')
    return chatReply(reply);
  return errorReply(reply.status, reply.body);
}

async function workerResult(reviewCase: ReviewCase): Promise<{
  result: ReviewResult;
  requests: number;
}> {
  const base = sampleReviewCommand();
  const command: ReviewCommand = {
    ...base,
    mr: { ...base.mr, changedFiles: reviewCase.changedFiles },
    policy: {
      ...base.policy,
      strictness: reviewCase.strictness,
      ignoredGlobs: reviewCase.ignoredGlobs,
      maxFindings: 50,
    },
    payload: { trigger: base.payload.trigger, mode: base.payload.mode },
  };
  const fake = new OpenAiFake(reviewCase.modelReplies.map(workerReply));
  const catalog = buildHarnessCatalog(await readHarnessTree(path.resolve('harness')));
  const basePack = catalog.forModel(command.model);
  const pack = {
    ...basePack,
    review: { ...basePack.review, maxChunkTokens: reviewCase.maxChunkTokens },
  };
  const ctx: HandlerContext<ReviewCommand> = {
    command,
    workspace: new FakeWorkspace({ diff: reviewCase.diff, rules: '' }),
    llm: createOpenAiRunner({
      baseUrl: 'https://llm.test/v1',
      apiKey: { read: () => 'k' },
      fetch: fake.fetch,
    }),
    harness: pack,
    tools: undefined,
    signal: new AbortController().signal,
    deadlineAt: new Date(Date.now() + 60_000),
    logger: silentLogger,
    clock: new WorkerClock(),
  };
  const handled = await createReviewHandler().handle(ctx);
  return { result: handled.output, requests: fake.requests.length };
}

for (const reviewCase of REVIEW_CASES)
  void test(`review parity: ${reviewCase.name}`, async () => {
    const worker = await workerResult(reviewCase);
    assert.deepEqual(worker.result, reviewCase.expected);
    assert.equal(worker.requests, reviewCase.expectedRequests);
  });
