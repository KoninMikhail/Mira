import type { OpenCodeHostOptions } from './open-code-host-options.ts';
/** The real SDK is loaded only by `createSdkHost`, and only on the first call. */
import type { OpenCodeHost } from './open-code-host.ts';
import { sdkCreateOptions } from './sdk-create-options.ts';

export async function createSdkHost(options: OpenCodeHostOptions): Promise<OpenCodeHost> {
  const { OpenCode } = await import('@opencode/sdk');
  const host = await OpenCode.create(sdkCreateOptions(options.configDir));
  return host;
}
