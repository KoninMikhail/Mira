/** Optional v2 routing metadata cannot introduce new tools or tool arguments. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { sampleReviewResult, sampleRoutedReply } from './fixtures.ts';
import {
  ContractError,
  decodeCommand,
  decodeResult,
  encodeCommand,
  encodeResult,
  validateCommand,
  validateResult,
  type ReplyWorkerResult,
} from './index.ts';

test('routing survives a v2 round trip and rejects unexpected verbs or unbounded examples', () => {
  const command = sampleRoutedReply();
  assert.deepEqual(decodeCommand(encodeCommand(command)), command);
  const result: ReplyWorkerResult = {
    ...sampleReviewResult(),
    kind: 'reply',
    commandId: command.commandId,
    outcome: {
      status: 'succeeded',
      degradations: [],
      output: { body: 'fallback', decision: { intent: 'ignore', mode: 'ask' } },
    },
  };
  assert.deepEqual(decodeResult(encodeResult(result)), result);
  for (const decision of [
    { intent: 'merge', mode: 'run' },
    { intent: 'status', mode: 'force' },
    null,
  ])
    assert.throws(
      () =>
        validateResult({
          ...result,
          outcome: { ...result.outcome, output: { body: 'oops', decision } },
        }),
      ContractError,
    );
  for (const examples of [
    [{ phrase: 'hi', intent: 'approve' }],
    Array.from({ length: 9 }, () => ({ phrase: 'x', intent: 'status' })),
  ])
    assert.throws(
      () =>
        validateCommand({
          ...command,
          payload: { ...command.payload, routing: { context: 'thread', examples } },
        }),
      ContractError,
    );
});
