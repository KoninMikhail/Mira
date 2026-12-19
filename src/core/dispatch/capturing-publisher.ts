import type { PublishInput, Publisher } from '../ports/index.ts';

/** Records `publish` calls in order. */
export class CapturingPublisher implements Publisher {
  readonly published: PublishInput[] = [];

  publish(input: PublishInput): Promise<void> {
    this.published.push(input);
    return Promise.resolve();
  }
}
