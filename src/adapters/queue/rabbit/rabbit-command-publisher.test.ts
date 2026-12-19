/** Confirmed command publisher. One publish is in flight on the channel at a time. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { sampleReviewCommand } from '../../../contracts/worker/fixtures.ts';
import { encodeCommand } from '../../../contracts/worker/index.ts';
import { RabbitCommandPublisher } from './rabbit-command-publisher.ts';
import type { ExchangeConfirmChannel } from './types.ts';
import { workerTopologyNames } from './worker-topology-names.ts';

type PublishOptions = {
  persistent: boolean;
  mandatory: boolean;
  messageId: string;
  contentType: string;
};

class FakeCommandChannel extends EventEmitter implements ExchangeConfirmChannel {
  readonly publishes: Array<{
    exchange: string;
    routingKey: string;
    content: Buffer;
    options: PublishOptions;
  }> = [];
  readonly order: string[] = [];
  mode: 'ack' | 'return' = 'ack';
  holdConfirms = false;
  closeCalls = 0;
  onPublish: (() => void) | undefined;
  readonly #release: Array<() => void> = [];

  publish(exchange: string, routingKey: string, content: Buffer, options: PublishOptions): boolean {
    this.order.push('publish');
    this.publishes.push({ exchange, routingKey, content, options });
    this.onPublish?.();
    if (this.mode === 'return')
      this.emit('return');

    return true;
  }

  waitForConfirms(): Promise<void> {
    this.order.push('wait');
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

function publisherFor(channel: FakeCommandChannel): RabbitCommandPublisher {
  return new RabbitCommandPublisher({ channel, names });
}

async function nextTurn(): Promise<void> {
  await Promise.resolve();
  await Promise.resolve();
}

void test('publish sends the encoded command to the command exchange', async () => {
  const channel = new FakeCommandChannel();
  const command = sampleReviewCommand();

  const status = await publisherFor(channel).publish(command);

  assert.equal(status, 'confirmed');
  assert.equal(channel.publishes.length, 1);
  const sent = channel.publishes[0];
  assert.ok(sent);
  assert.equal(sent.exchange, 'mira.worker.commands');
  assert.equal(sent.routingKey, 'default');
  assert.equal(sent.routingKey, command.route);
  assert.deepEqual(sent.content, encodeCommand(command));
  assert.deepEqual(sent.options, {
    persistent: true,
    mandatory: true,
    messageId: command.commandId,
    contentType: 'application/json',
  });
});

void test('a returned command resolves unroutable', async () => {
  const channel = new FakeCommandChannel();
  channel.mode = 'return';

  const status = await publisherFor(channel).publish(sampleReviewCommand());

  assert.equal(status, 'unroutable');
});

void test('concurrent publishes wait for the previous confirm', async () => {
  const channel = new FakeCommandChannel();
  channel.holdConfirms = true;
  const publisher = publisherFor(channel);
  const second = { ...sampleReviewCommand(), commandId: 'review:group/app:42:bbbb' };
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
  const firstPublish = publisher.publish(sampleReviewCommand());
  const secondPublish = publisher.publish(second);
  await nextTurn();

  assert.deepEqual(channel.order, ['publish', 'wait']);

  channel.releaseConfirm();
  await secondStarted;

  assert.deepEqual(channel.order, ['publish', 'wait', 'confirmed', 'publish', 'wait']);

  channel.releaseConfirm();
  const statuses = await Promise.all([firstPublish, secondPublish]);
  assert.deepEqual(statuses, ['confirmed', 'confirmed']);
  assert.equal(channel.publishes.length, 2);
  assert.equal(channel.publishes[1]?.options.messageId, second.commandId);
});

void test('close closes the channel once', async () => {
  const channel = new FakeCommandChannel();
  const publisher = publisherFor(channel);

  await publisher.close();
  await publisher.close();

  assert.equal(channel.closeCalls, 1);
});
