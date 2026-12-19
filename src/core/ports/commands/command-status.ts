export type CommandStatus =
  | 'dispatched'
  | 'retry-wait'
  | 'succeeded'
  | 'failed'
  | 'stale'
  | 'expired';
