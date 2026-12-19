import type { FakeReply } from './fake-reply.ts';

export function errorReply(status: number, message: string): FakeReply {
  return {
    status,
    body: { error: { message, type: 'error', code: null } },
  };
}
