import type { AgentOptions } from '@cursor/sdk';

import type { CursorAgentHandle } from './cursor-agent-handle.ts';

export type CursorAgentFactory = (options: AgentOptions) => Promise<CursorAgentHandle>;
