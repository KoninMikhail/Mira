import type { AnthropicStopDetailsFixture } from './anthropic-stop-details-fixture.ts';
import type { AnthropicUsageFixture } from './anthropic-usage-fixture.ts';

export interface MessageReplyOptions {
  stopReason?: string | null;
  usage?: AnthropicUsageFixture;
  stopDetails?: AnthropicStopDetailsFixture;
}
