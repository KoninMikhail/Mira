/** Worker health endpoint. Listens on an ephemeral port so tests do not collide. */
import assert from 'node:assert/strict';
import test from 'node:test';

import { startHealthServer } from './health.ts';

async function read(port: number, path: string): Promise<{ status: number; body: string }> {
  const response = await fetch(`http://127.0.0.1:${port}${path}`);
  return { status: response.status, body: await response.text() };
}

test('GET /healthz returns ok when the worker is healthy', async () => {
  const server = await startHealthServer({ port: 0, isHealthy: () => true });
  try {
    assert.ok(server.port > 0);
    const response = await read(server.port, '/healthz');
    assert.equal(response.status, 200);
    assert.equal(response.body, 'ok');
  } finally {
    await server.close();
  }
});

test('GET /healthz returns unhealthy when the worker is not healthy', async () => {
  const server = await startHealthServer({ port: 0, isHealthy: () => false });
  try {
    const response = await read(server.port, '/healthz');
    assert.equal(response.status, 503);
    assert.equal(response.body, 'unhealthy');
  } finally {
    await server.close();
  }
});

test('GET /other returns 404', async () => {
  const server = await startHealthServer({ port: 0, isHealthy: () => true });
  try {
    const response = await read(server.port, '/other');
    assert.equal(response.status, 404);
  } finally {
    await server.close();
  }
});

test('close stops the health server', async () => {
  const server = await startHealthServer({ port: 0, isHealthy: () => true });
  const { port } = server;
  await server.close();
  await assert.rejects(read(port, '/healthz'));
});
