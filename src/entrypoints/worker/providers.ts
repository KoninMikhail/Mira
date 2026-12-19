/** Stubs for a worker process that has no model or workspace provider. */
import {
  LlmError,
  WorkspaceError,
  type LlmRunner,
  type WorkspaceProvider,
} from '../../worker/ports/index.ts';

export const disabledLlm: LlmRunner = {
  name: 'none',
  version: '0',
  capabilities: { workspace: false, jsonSchema: false, tools: false },
  run(): Promise<never> {
    return Promise.reject(new LlmError('internal', 'no LLM provider is configured'));
  },
};

export const disabledWorkspaces: WorkspaceProvider = {
  open(): Promise<never> {
    return Promise.reject(new WorkspaceError('checkout', 'no workspace provider is configured'));
  },
  sweep(): Promise<number> {
    return Promise.resolve(0);
  },
};
