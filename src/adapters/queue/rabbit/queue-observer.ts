/** Intake only. No worker command queues, delivery acknowledgements or MR contents. */
export interface QueueObserver {
  observes(project: string): boolean;
  record(project: string, id: string, admittedAt: string, takenAt?: string): Promise<void>;
  unavailable(project: string): void;
}
