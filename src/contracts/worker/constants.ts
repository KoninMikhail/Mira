export const WORKER_SCHEMA_VERSION = 2;

export type WorkerSchemaVersion = typeof WORKER_SCHEMA_VERSION;

export const MAX_COMMAND_BYTES = 1_048_576;

export const MAX_RESULT_BYTES = 1_048_576;

export const ROUTE_NAME_PATTERN = /^[a-z][a-z0-9_-]{0,62}$/;
