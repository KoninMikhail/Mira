import assert from 'node:assert/strict';
import { test } from 'node:test';

import { ContractError, type ContractErrorCode } from './contract-error.ts';
import { decodeResult } from './decode-result.ts';
import { encodeResult } from './encode-result.ts';
import { sampleFailedResult, sampleReviewResult } from './fixtures.ts';

function expectContractError(fn: () => unknown, code: ContractErrorCode, path: string): void {
  assert.throws(
    fn,
    (error: unknown) =>
      error instanceof ContractError && error.code === code && error.path === path,
  );
}

function mutate(base: object, apply: (draft: any) => void): Buffer {
  const draft = structuredClone(base);
  apply(draft);
  return Buffer.from(JSON.stringify(draft));
}

test('review result round-trips', () => {
  const result = sampleReviewResult();
  assert.deepEqual(decodeResult(encodeResult(result)), result);
});

test('failed result round-trips', () => {
  const result = sampleFailedResult();
  assert.deepEqual(decodeResult(encodeResult(result)), result);
});

const resultRejections: ReadonlyArray<{
  name: string;
  code: ContractErrorCode;
  path: string;
  bytes: () => Buffer;
}> = [
  {
    name: 'an unknown outcome status',
    code: 'malformed',
    path: 'outcome.status',
    bytes: () =>
      mutate(sampleReviewResult(), (draft) => {
        draft.outcome.status = 'done';
      }),
  },
  {
    name: 'an unknown verdict',
    code: 'malformed',
    path: 'outcome.output.verdict',
    bytes: () =>
      mutate(sampleReviewResult(), (draft) => {
        draft.outcome.output.verdict = 'meh';
      }),
  },
  {
    name: 'an unknown severity',
    code: 'malformed',
    path: 'outcome.output.findings[0].severity',
    bytes: () =>
      mutate(sampleReviewResult(), (draft) => {
        draft.outcome.output.findings[0].severity = 'info';
      }),
  },
  {
    name: 'a negative lineStart',
    code: 'malformed',
    path: 'outcome.output.findings[0].lineStart',
    bytes: () =>
      mutate(sampleReviewResult(), (draft) => {
        draft.outcome.output.findings[0].lineStart = -1;
      }),
  },
  {
    name: 'an unknown failure class',
    code: 'malformed',
    path: 'outcome.failure.class',
    bytes: () =>
      mutate(sampleFailedResult(), (draft) => {
        draft.outcome.failure.class = 'fatal';
      }),
  },
  {
    name: 'a failure message longer than 400 characters',
    code: 'malformed',
    path: 'outcome.failure.message',
    bytes: () =>
      mutate(sampleFailedResult(), (draft) => {
        draft.outcome.failure.message = 'x'.repeat(401);
      }),
  },
  {
    name: 'a negative token count',
    code: 'malformed',
    path: 'usage.inputTokens',
    bytes: () =>
      mutate(sampleReviewResult(), (draft) => {
        draft.usage.inputTokens = -5;
      }),
  },
  {
    name: 'a describe success without description',
    code: 'malformed',
    path: 'outcome.output.description',
    bytes: () =>
      mutate(sampleFailedResult(), (draft) => {
        draft.kind = 'describe';
        draft.outcome = { status: 'succeeded', output: { body: 'x' } };
      }),
  },
];

for (const row of resultRejections)
  test(`decodeResult rejects ${row.name}`, () => {
    expectContractError(() => decodeResult(row.bytes()), row.code, row.path);
  });
