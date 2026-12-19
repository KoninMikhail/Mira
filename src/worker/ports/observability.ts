/** Logger for the worker runtime. Implementations live in `src/adapters/*`. */
export type LogFields = Record<string, unknown>;

export interface WorkerLogger {
  debug(message: string, fields?: LogFields): void;
  info(message: string, fields?: LogFields): void;
  warn(message: string, fields?: LogFields): void;
  error(message: string, fields?: LogFields): void;
}
