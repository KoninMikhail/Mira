/** Exchange publisher confirms. A full socket buffer is back-pressure, not a refusal. */
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';

import { publishConfirmed } from './publish-confirmed.ts';
import type { ExchangeConfirmChannel } from './types.ts';

type PublishOptions = {
  persistent: boolean;
  mandatory: boolean;
  messageId: string;
  contentType: string;
};

class FakeExchangeChannel extends EventEmitter implements ExchangeConfirmChannel {
  readonly publishes: Array<{
    exchange: string;
    routingKey: string;
    content: Buffer;
    options: PublishOptions;
  }> = [];
  mode: 'ack' | 'return' | 'nack' | 'closed' | 'backpressure' = 'ack';

  publish(exchange: string, routingKey: string, content: Buffer, options: PublishOptions): boolean {
    if (this.mode === 'closed')
      throw new Error('channel closed');

    this.publishes.push({ exchange, routingKey, content, options });
    if (this.mode === 'return')
      this.emit('return');

    return this.mode !== 'backpressure';
  }

  waitForConfirms(): Promise<void> {
    if (this.mode === 'nack')
      return Promise.reject(new Error('nack'));

    return Promise.resolve();
  }
}

const body = Buffer.from('{"ok":true}');
const message = { exchange: 'x', routingKey: 'k', body, messageId: 'm1' };

function assertListenerRemoved(channel: FakeExchangeChannel): void {
  assert.equal(channel.listenerCount('return'), 0);
}

void test('a confirmed publish records the exchange, routing key, and options', async () => {
  const channel = new FakeExchangeChannel();
  const status = await publishConfirmed(channel, message);

  assert.equal(status, 'confirmed');
  assert.equal(channel.publishes.length, 1);
  const sent = channel.publishes[0];
  assert.ok(sent);
  assert.equal(sent.exchange, 'x');
  assert.equal(sent.routingKey, 'k');
  assert.equal(sent.content, body);
  assert.deepEqual(sent.options, {
    persistent: true,
    mandatory: true,
    messageId: 'm1',
    contentType: 'application/json',
  });
  assertListenerRemoved(channel);
});

void test('back-pressure waits for drain and then confirms', async () => {
  const channel = new FakeExchangeChannel();
  channel.mode = 'backpressure';
  const pending = publishConfirmed(channel, message);
  setTimeout(() => {
    channel.emit('drain');
  }, 10);
  const status = await pending;

  assert.equal(status, 'confirmed');
  assertListenerRemoved(channel);
});

void test('a mandatory return is unroutable', async () => {
  const channel = new FakeExchangeChannel();
  channel.mode = 'return';
  const status = await publishConfirmed(channel, message);

  assert.equal(status, 'unroutable');
  assertListenerRemoved(channel);
});

void test('a confirm nack is a failed confirm', async () => {
  const channel = new FakeExchangeChannel();
  channel.mode = 'nack';
  const status = await publishConfirmed(channel, message);

  assert.equal(status, 'failed');
  assertListenerRemoved(channel);
});

void test('a closed channel is unavailable', async () => {
  const channel = new FakeExchangeChannel();
  channel.mode = 'closed';
  const status = await publishConfirmed(channel, message);

  assert.equal(status, 'unavailable');
  assertListenerRemoved(channel);
});
