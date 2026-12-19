import assert from 'node:assert/strict';
import { test } from 'node:test';

import { MAX_COMMAND_BYTES } from './constants.ts';
import { ContractError, type ContractErrorCode } from './contract-error.ts';
import { encodeCommand } from './encode-command.ts';
import { sampleReviewCommand } from './fixtures.ts';

function expectContractError(fn: () => unknown, code: ContractErrorCode, path: string): void {
  assert.throws(
    fn,
    (error: unknown) =>
      error instanceof ContractError && error.code === code && error.path === path,
  );
}

test('encodeCommand rejects an empty model', () => {
  expectContractError(
    () => encodeCommand({ ...sampleReviewCommand(), model: '' }),
    'malformed',
    'model',
  );
});

test('encodeCommand rejects an oversized command', () => {
  const command = sampleReviewCommand();
  command.mr.description = 'x'.repeat(MAX_COMMAND_BYTES);
  expectContractError(() => encodeCommand(command), 'too-large', '');
});
