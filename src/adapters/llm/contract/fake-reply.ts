export interface FakeReply {
  status: number;
  body: unknown;
  delayMs?: number;
  hang?: boolean;
}
