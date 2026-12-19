export interface TopologyChannel {
  assertExchange(
    name: string,
    type: 'direct' | 'fanout',
    options: { durable: boolean },
  ): Promise<unknown>;
  assertQueue(
    name: string,
    options: { durable: boolean; arguments?: Record<string, unknown> },
  ): Promise<unknown>;
  bindQueue(queue: string, exchange: string, routingKey: string): Promise<unknown>;
}
