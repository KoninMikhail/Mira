import type { OpenCodeHostOptions } from './open-code-host-options.ts';
import type { OpenCodeHost } from './open-code-host.ts';

export type OpenCodeHostFactory = (options: OpenCodeHostOptions) => Promise<OpenCodeHost>;
