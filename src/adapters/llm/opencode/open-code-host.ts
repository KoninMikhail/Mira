import type { OpenCodePermissionRule } from './open-code-permission-rule.ts';
import type { OpenCodeRequestOptions } from './open-code-request-options.ts';
import type { OpenCodeTokens } from './open-code-tokens.ts';

export interface OpenCodeHost {
  readonly sessions: {
    create(
      input: {
        title: string;
        location: { directory: string };
        model: { id: string; providerID: string };
        permissions: readonly OpenCodePermissionRule[];
      },
      requestOptions?: OpenCodeRequestOptions,
    ): Promise<{ id: string }>;
    generate(
      input: { sessionID: string; prompt: string },
      requestOptions?: OpenCodeRequestOptions,
    ): Promise<{ text: string; tokens: OpenCodeTokens; cost: number }>;
    interrupt(input: { sessionID: string }): Promise<{ interrupted: boolean }>;
    remove(input: { sessionID: string }): Promise<void>;
  };
  readonly credential: {
    create(input: {
      integrationID: string;
      label: string;
      value: { type: 'key'; key: string };
      activate: boolean;
    }): Promise<{ id: string }>;
    remove(input: { credentialID: string }): Promise<void>;
  };
  close(): Promise<void>;
}
