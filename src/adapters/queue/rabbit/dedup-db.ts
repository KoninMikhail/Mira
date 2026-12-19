export interface DedupDb {
  query(text: string, params?: readonly unknown[]): Promise<{ rowCount: number | null }>;
}
