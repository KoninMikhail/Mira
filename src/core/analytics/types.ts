export interface PilotEvent {
  kind: 'owner' | 'eligible' | 'push' | 'closed' | 'call' | 'auto' | 'explicit' | 'finding';
  key: string;
  actor?: string;
  name?: string;
  at: string;
}

export type ReportRow = Record<string, string | number | boolean | null>;
export type Dataset = 'trends' | 'summary' | 'findings' | 'participants';
