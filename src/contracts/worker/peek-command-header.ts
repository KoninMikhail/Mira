import { isWorkerKind } from './is-worker-kind.ts';
import { textOf } from './text-of.ts';
import type { WorkerKind } from './types.ts';

export interface CommandHeader {
  commandId: string;
  kind: WorkerKind;
  attempt: number;
  route: string;
  model: string;
  headSha: string;
}

function peekString(value: unknown): string {
  return typeof value === 'string'
    ? value
    : '';
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function peekHeadSha(value: unknown): string {
  if (!isPlainRecord(value))
    return '';
  return peekString(value['headSha']);
}

/** Read the routing header. Returns undefined instead of throwing. */
export function peekCommandHeader(bytes: Buffer | string): CommandHeader | undefined {
  try {
    const parsed: unknown = JSON.parse(textOf(bytes));
    if (!isPlainRecord(parsed))
      return undefined;
    const commandId = parsed['commandId'];
    const kind = parsed['kind'];
    const attempt = parsed['attempt'];
    const commandIdOk = typeof commandId === 'string' && commandId !== '';
    if (!commandIdOk)
      return undefined;
    if (!isWorkerKind(kind))
      return undefined;
    const attemptOk = typeof attempt === 'number' && Number.isInteger(attempt) && attempt >= 1;
    if (!attemptOk)
      return undefined;
    return {
      commandId,
      kind,
      attempt,
      route: peekString(parsed['route']),
      model: peekString(parsed['model']),
      headSha: peekHeadSha(parsed['target']),
    };
  } catch {
    return undefined;
  }
}
