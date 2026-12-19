/** Clock for the worker runtime. Implementations live in `src/adapters/*`. */
export interface WorkerClock {
  now(): Date;
}
