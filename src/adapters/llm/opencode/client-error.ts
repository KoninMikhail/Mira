import { isPresent } from '../../../shared/lib/guards/index.ts';

export function clientError(reason: 'Transport' | 'UnexpectedStatus', status?: number): Error {
  return Object.assign(new Error(reason), {
    name: 'ClientError',
    reason,
    ...(isPresent(status)
      ? { cause: { status } }
      : {}),
  });
}
