/** Confirmed result publisher. One publish is in flight on the channel at a time. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { sampleReviewResult } from '../../../contracts/worker/fixtures.ts';
import { ContractError, encodeResult } from '../../../contracts/worker/index.ts';
import { ResultPublishError } from '../../../worker/ports/index.ts';
import { RabbitResultSink } from './rabbit-result-sink.ts';
import type { ExchangeConfirmChannel } from './types.ts';
import { workerTopologyNames } from './worker-topology-names.ts';

type PublishOptions = {
  persistent: boolean;
  mandatory: boolean;
  messageId: string;
  contentType: string;
};

class FakeResultChannel extends EventEmitter implements ExchangeConfirmChannel {
  readonly publishes: Array<{
    exchange: string;
    routingKey: string;
    content: Buffer;
    options: PublishOptions;
  }> = [];
  readonly order: string[] = [];
  mode: 'ack' | 'return' | 'nack' | 'closed' = 'ack';
  holdConfirms = false;
  closeCalls = 0;
  onPublish: (() => void) | undefined;
  readonly #release: Array<() => void> = [];

  publish(exchange: string, routingKey: string, content: Buffer, options: PublishOptions): boolean {
    if (this.mode === 'closed')
      throw new Error('channel closed');

    this.order.push('publish');
    this.publishes.push({ exchange, routingKey, content, options });
    this.onPublish?.();
    if (this.mode === 'return')
      this.emit('return');

    return true;
  }

  waitForConfirms(): Promise<void> {
    this.order.push('wait');
    if (this.mode === 'nack')
      return Promise.reject(new Error('nack'));
    if (!this.holdConfirms)
      return Promise.resolve();

    return new Promise((resolve) => {
      this.#release.push(() => {
        this.order.push('confirmed');
        resolve();
      });
    });
  }

  releaseConfirm(): void {
    const next = this.#release.shift();
    if (!next)
      throw new Error('no confirm is waiting');

    next();
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    return Promise.resolve();
  }
}

const names = workerTopologyNames('mira');

function sinkFor(channel: FakeResultChannel): RabbitResultSink {
  return new RabbitResultSink({ channel, names });
}

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

void test('publish sends the encoded result to the result exchange', async () => {
  const channel = new FakeResultChannel();
  const result = sampleReviewResult();

  await sinkFor(channel).publish(result);

  assert.equal(channel.publishes.length, 1);
  const sent = channel.publishes[0];
  assert.ok(sent);
  assert.equal(sent.exchange, 'mira.worker.results');
  assert.equal(sent.routingKey, 'result');
  assert.equal(sent.options.messageId, result.commandId);
  assert.deepEqual(sent.content, encodeResult(result));
});

void test('a returned result rejects with ResultPublishError unroutable', async () => {
  const channel = new FakeResultChannel();
  channel.mode = 'return';

  await assert.rejects(
    () => sinkFor(channel).publish(sampleReviewResult()),
    (error: unknown) => {
      assert.ok(error instanceof ResultPublishError);
      assert.equal(error.status, 'unroutable');
      return true;
    },
  );
});

void test('nack and a closed channel reject with failed and unavailable', async () => {
  const nack = new FakeResultChannel();
  nack.mode = 'nack';
  await assert.rejects(
    () => sinkFor(nack).publish(sampleReviewResult()),
    (error: unknown) => {
      assert.ok(error instanceof ResultPublishError);
      assert.equal(error.status, 'failed');
      return true;
    },
  );

  const closed = new FakeResultChannel();
  closed.mode = 'closed';
  await assert.rejects(
    () => sinkFor(closed).publish(sampleReviewResult()),
    (error: unknown) => {
      assert.ok(error instanceof ResultPublishError);
      assert.equal(error.status, 'unavailable');
      return true;
    },
  );
});

void test('an invalid result rejects with ContractError and publishes nothing', async () => {
  const channel = new FakeResultChannel();
  const invalid = { ...sampleReviewResult(), workerId: '' };

  await assert.rejects(
    () => sinkFor(channel).publish(invalid),
    (error: unknown) => error instanceof ContractError,
  );
  assert.deepEqual(channel.publishes, []);
});

void test('concurrent publishes wait for the previous confirm', async () => {
  const channel = new FakeResultChannel();
  channel.holdConfirms = true;
  const sink = sinkFor(channel);
  const second = { ...sampleReviewResult(), commandId: 'review:group/app:42:bbbb' };
  let publishes = 0;
  const secondStarted = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => {
      reject(new Error('second publish did not start'));
    }, 200);
    channel.onPublish = () => {
      publishes += 1;
      if (publishes !== 2)
        return;

      clearTimeout(timer);
      resolve();
    };
  });
  const firstPublish = sink.publish(sampleReviewResult());
  const secondPublish = sink.publish(second);
  await nextTurn();

  assert.deepEqual(channel.order, ['publish', 'wait']);

  channel.releaseConfirm();
  await secondStarted;

  assert.deepEqual(channel.order, ['publish', 'wait', 'confirmed', 'publish', 'wait']);

  channel.releaseConfirm();
  await Promise.all([firstPublish, secondPublish]);
  assert.equal(channel.publishes.length, 2);
  assert.equal(channel.publishes[1]?.options.messageId, second.commandId);
});

void test('close closes the channel once', async () => {
  const channel = new FakeResultChannel();
  const sink = sinkFor(channel);

  await sink.close();
  await sink.close();

  assert.equal(channel.closeCalls, 1);
});
