import type { FakeReply } from '../contract/index.ts';

export function anthropicErrorReply(status: number, message: string, type?: string): FakeReply {
  return {
    status,
    body: {
      type: 'error',
      error: { type: type ?? 'api_error', message },
      request_id: 'req_test',
    },
  };
}
