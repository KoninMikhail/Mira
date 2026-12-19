import type { WorkerClock } from '../ports/index.ts';

export class FakeClock implements WorkerClock {
  #now: Date;

  constructor(start?: Date) {
    this.#now = new Date(start ?? new Date('2026-01-01T00:00:05.000Z'));
  }

  now(): Date {
    return new Date(this.#now);
  }

  advance(ms: number): void {
    this.#now = new Date(this.#now.getTime() + ms);
  }

  set(date: Date): void {
    this.#now = new Date(date);
  }
}
