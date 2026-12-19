/**
 * Wall-clock access behind a port, so time-dependent logic (enqueue timestamps,
 * TTL/GC, metrics) stays deterministic in tests.
 */
export interface Clock {
  now(): Date;
}
