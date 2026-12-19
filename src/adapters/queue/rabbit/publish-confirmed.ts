/**
 * Mandatory publisher confirms for an exchange publish.
 * `publish` returning false is socket back-pressure. Wait for `drain`.
 * A basic.return on a mandatory publish is unroutable, not success.
 */
import type { ConfirmStatus, ExchangeConfirmChannel } from './types.ts';

function waitForDrain(channel: ExchangeConfirmChannel): Promise<void> {
  return new Promise((resolve) => {
    channel.once('drain', () => {
      resolve();
    });
  });
}

export async function publishConfirmed(
  channel: ExchangeConfirmChannel,
  message: { exchange: string; routingKey: string; body: Buffer; messageId: string },
): Promise<ConfirmStatus> {
  let returned = false;
  const onReturn = (): void => {
    returned = true;
  };

  channel.once('return', onReturn);

  try {
    const wrote = channel.publish(message.exchange, message.routingKey, message.body, {
      persistent: true,
      mandatory: true,
      messageId: message.messageId,
      contentType: 'application/json',
    });

    if (!wrote)
      await waitForDrain(channel);

    try {
      await channel.waitForConfirms();
    } catch {
      return 'failed';
    }

    if (returned)
      return 'unroutable';

    return 'confirmed';
  } catch {
    return 'unavailable';
  } finally {
    channel.removeListener('return', onReturn);
  }
}
