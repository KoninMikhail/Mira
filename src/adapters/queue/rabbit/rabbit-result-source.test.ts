/** Polling result source. The source never acks; the delivery does. */
import assert from 'node:assert/strict';
import { test } from 'node:test';

import { RabbitResultSource } from './rabbit-result-source.ts';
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

  get(queue: string, options: { noAck: false }): Promise<false | RawMessage> {
    this.gets.push({ queue, noAck: options.noAck });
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

const RESULT_QUEUE = 'mira.core.results';

function sourceFor(channel: FakeGetChannel, pollMs = 200): RabbitResultSource {
  return new RabbitResultSource({ channel, queue: RESULT_QUEUE, pollMs });
}

void test('take returns the message body and settlements map onto ack and nack', async () => {
  const channel = new FakeGetChannel();
  const acked: RawMessage = { content: Buffer.from('ack'), fields: { redelivered: false } };
  const released: RawMessage = { content: Buffer.from('release'), fields: { redelivered: false } };
  const rejected: RawMessage = { content: Buffer.from('reject'), fields: { redelivered: false } };
  channel.messages.push(acked, released, rejected);
  const source = sourceFor(channel);
  const signal = new AbortController().signal;
  const ackDelivery = await source.take(signal);
  const releaseDelivery = await source.take(signal);
  const rejectDelivery = await source.take(signal);
  assert.ok(ackDelivery);
  assert.ok(releaseDelivery);
  assert.ok(rejectDelivery);
  assert.deepEqual(ackDelivery.body, acked.content);

  await ackDelivery.ack();
  await releaseDelivery.release();
  await rejectDelivery.reject();

  assert.deepEqual(channel.gets, [
    { queue: RESULT_QUEUE, noAck: false },
    { queue: RESULT_QUEUE, noAck: false },
    { queue: RESULT_QUEUE, noAck: false },
  ]);
  assert.deepEqual(channel.acks, [acked]);
  assert.deepEqual(channel.nacks, [
    { message: released, allUpTo: false, requeue: true },
    { message: rejected, allUpTo: false, requeue: false },
  ]);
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
  assert.ok(Date.now() - started < 1000);
});
