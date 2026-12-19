/**
 * Tools a model may call while handling one command. The shape matches the
 * core tool port so one adapter can satisfy both. Implementations live in
 * `src/adapters/*`.
 */

export interface WorkerToolDefinition {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

export interface WorkerToolCatalog {
  list(): readonly WorkerToolDefinition[];
  call(name: string, args: unknown): Promise<string>;
}
