import { timingSafeEqual } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

import { isLoopbackAddress } from './is-loopback-address.ts';

export function authorizeAdmin(req: IncomingMessage, adminToken: string): boolean {
  const expected = adminToken.trim();

  if (expected !== '') {
    const given = adminTokenFromRequest(req);
    return given !== undefined && secretsEqual(given, expected);
  }

  return isLoopbackAddress(req.socket.remoteAddress);
}

function adminTokenFromRequest(req: IncomingMessage): string | undefined {
  const dedicated = headerValue(req.headers['x-mira-admin-token']);

  if (dedicated !== undefined && dedicated !== '')
    return dedicated;

  const authorization = headerValue(req.headers.authorization);

  if (authorization === undefined)
    return undefined;

  const match = /^Bearer\s+(\S+)/i.exec(authorization);
  return match?.[1];
}

function headerValue(value: string | string[] | undefined): string | undefined {
  if (Array.isArray(value))
    return value[0];

  return value;
}

function secretsEqual(given: string, expected: string): boolean {
  const a = Buffer.from(given);
  const b = Buffer.from(expected);

  if (a.length !== b.length) {
    timingSafeEqual(b, b);
    return false;
  }

  return timingSafeEqual(a, b);
}
