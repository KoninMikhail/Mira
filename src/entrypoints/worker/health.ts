/** HTTP liveness probe. Binds `0.0.0.0` and reports the port the OS assigned. */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

import { isPresent } from '../../shared/lib/guards/index.ts';

export interface HealthServer {
  close(): Promise<void>;
  port: number;
}

function requestPath(url: string | undefined): string {
  if (!isPresent(url))
    return '';
  const query = url.indexOf('?');
  if (query === -1)
    return url;
  return url.slice(0, query);
}

function write(response: ServerResponse, status: number, body: string): void {
  response.writeHead(status, { 'content-type': 'text/plain; charset=utf-8' });
  response.end(body);
}

function respond(
  request: IncomingMessage,
  response: ServerResponse,
  isHealthy: () => boolean,
): void {
  const healthz = request.method === 'GET' && requestPath(request.url) === '/healthz';
  if (!healthz) {
    write(response, 404, '');
    return;
  }
  if (isHealthy()) {
    write(response, 200, 'ok');
    return;
  }
  write(response, 503, 'unhealthy');
}

function boundPort(server: Server): number {
  const address = server.address();
  if (address === null || typeof address === 'string')
    throw new Error('health server did not bind a TCP port');
  return address.port;
}

function closeServer(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => {
      if (isPresent(error))
        reject(error);
      else
        resolve();
    });
  });
}

function listen(server: Server, port: number): Promise<HealthServer> {
  return new Promise((resolve, reject) => {
    const onError = (error: Error): void => {
      reject(error);
    };
    server.once('error', onError);
    server.listen(port, '0.0.0.0', () => {
      server.off('error', onError);
      resolve({ port: boundPort(server), close: () => closeServer(server) });
    });
  });
}

export function startHealthServer(options: {
  port: number;
  isHealthy: () => boolean;
}): Promise<HealthServer> {
  const server = createServer((request, response) => {
    respond(request, response, options.isHealthy);
  });
  return listen(server, options.port);
}
