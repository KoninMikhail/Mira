/** Polling command source. The source never acks; the delivery does. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RabbitCommandSource } from './rabbit-command-source.ts';
import type { GetChannel } from './types.ts';

interface RawMessage {
  content: Buffer;
  fields: { redelivered: boolean };
}

class FakeGetChannel implements GetChannel {
  readonly messages: RawMessage[] = [];
  readonly acks: unknown[] = [];
  readonly nacks: Array<{ message: unknown; allUpTo: boolean; requeue: boolean }> = [];
  readonly gets: Array<{ queue: string; noAck: false }> = [];
  closeCalls = 0;
  failWith: Error | undefined;

  get(queue: string, options: { noAck: false }): Promise<false | RawMessage> {
    this.gets.push({ queue, noAck: options.noAck });
    if (this.failWith)
      return Promise.reject(this.failWith);

    const next = this.messages.shift();
    return Promise.resolve(next ?? false);
  }

  ack(message: unknown): void {
    this.acks.push(message);
  }

  nack(message: unknown, allUpTo: boolean, requeue: boolean): void {
    this.nacks.push({ message, allUpTo, requeue });
  }

  close(): Promise<void> {
    this.closeCalls += 1;
    return Promise.resolve();
  }
}

function sourceFor(channel: FakeGetChannel, pollMs = 200): RabbitCommandSource {
  return new RabbitCommandSource({ channel, queue: 'mira.worker.route.default', pollMs });
}

void test('take returns the message body and redelivered flag', async () => {
  const channel = new FakeGetChannel();
  const message: RawMessage = { content: Buffer.from('command'), fields: { redelivered: true } };
  channel.messages.push(message);
  const delivery = await sourceFor(channel).take(new AbortController().signal);

  assert.ok(delivery);
  assert.deepEqual(delivery.body, message.content);
  assert.equal(delivery.redelivered, true);
  assert.deepEqual(channel.gets, [{ queue: 'mira.worker.route.default', noAck: false }]);
  assert.deepEqual(channel.acks, []);
  assert.deepEqual(channel.nacks, []);
});

void test('ack, reject, and release map onto ack and nack', async () => {
  const channel = new FakeGetChannel();
  const acked: RawMessage = { content: Buffer.from('ack'), fields: { redelivered: false } };
  const rejected: RawMessage = { content: Buffer.from('reject'), fields: { redelivered: false } };
  const released: RawMessage = { content: Buffer.from('release'), fields: { redelivered: true } };
  channel.messages.push(acked, rejected, released);
  const source = sourceFor(channel);
  const signal = new AbortController().signal;
  const ackDelivery = await source.take(signal);
  const rejectDelivery = await source.take(signal);
  const releaseDelivery = await source.take(signal);
  assert.ok(ackDelivery);
  assert.ok(rejectDelivery);
  assert.ok(releaseDelivery);

  await ackDelivery.ack();
  await rejectDelivery.reject();
  await releaseDelivery.release();

  assert.deepEqual(channel.acks, [acked]);
  assert.deepEqual(channel.nacks, [
    { message: rejected, allUpTo: false, requeue: false },
    { message: released, allUpTo: false, requeue: true },
  ]);
});

void test('settling a delivery twice throws', async () => {
  const channel = new FakeGetChannel();
  const message: RawMessage = { content: Buffer.from('once'), fields: { redelivered: false } };
  channel.messages.push(message);
  const delivery = await sourceFor(channel).take(new AbortController().signal);
  assert.ok(delivery);
  await delivery.ack();

  await assert.rejects(
    () => delivery.ack(),
    (error: unknown) => {
      assert.ok(error instanceof Error);
      assert.equal(error.message, 'delivery already settled');
      return true;
    },
  );
  assert.deepEqual(channel.acks, [message]);
});

void test('an empty queue is polled until a message arrives', async () => {
  const channel = new FakeGetChannel();
  const message: RawMessage = { content: Buffer.from('later'), fields: { redelivered: false } };
  const controller = new AbortController();
  const pending = sourceFor(channel, 10).take(controller.signal);
  setTimeout(() => {
    channel.messages.push(message);
  }, 50);
  const delivery = await pending;

  assert.ok(delivery);
  assert.deepEqual(delivery.body, message.content);
  assert.ok(channel.gets.length > 1);
  controller.abort();
});

void test('abort while polling resolves undefined', async () => {
  const channel = new FakeGetChannel();
  const controller = new AbortController();
  const started = Date.now();
  const pending = sourceFor(channel, 10).take(controller.signal);
  setTimeout(() => {
    controller.abort();
  }, 15);
  const delivery = await pending;

  assert.equal(delivery, undefined);
  assert.ok(Date.now() - started < 50);
});

void test('a get failure rejects take', async () => {
  const channel = new FakeGetChannel();
  const error = new Error('connection lost');
  channel.failWith = error;

  await assert.rejects(
    () => sourceFor(channel).take(new AbortController().signal),
    (caught: unknown) => {
      assert.equal(caught, error);
      return true;
    },
  );
});

void test('close closes the channel once', async () => {
  const channel = new FakeGetChannel();
  const source = sourceFor(channel);

  await source.close();
  await source.close();

  assert.equal(channel.closeCalls, 1);
});
