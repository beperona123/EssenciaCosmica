import http from 'node:http';
import type { Socket } from 'node:net';
import { test, expect } from './fixtures';

/**
 * `fix-e2e-load-connection-resets` — Playwright's `request` / `page.request` send every call
 * through one process-wide keep-alive agent with no idle timeout of its own, so a pooled socket
 * can sit idle for many seconds between a worker's API calls. Node closes an idle keep-alive
 * socket after `keepAliveTimeout` (5 s) plus its 1 s buffer; when `next start` is busy right at
 * that deadline it closes the socket after the next request already reached it, and that call
 * fails with `read ECONNRESET`. The e2e server must keep idle connections open for the whole run.
 *
 * Mirrors Playwright's agent (keepAlive, no timeout, one socket) to keep a connection idle past
 * Node's default and check the server did not close it.
 */

const IDLE_PAST_NODE_DEFAULT_MS = 7_000;

function get(agent: http.Agent, url: string): Promise<{ status: number; socket: Socket; reused: boolean }> {
  return new Promise((resolve, reject) => {
    const req = http.get(url, { agent }, (res) => {
      res.resume();
      res.on('end', () => resolve({ status: res.statusCode ?? 0, socket: req.socket as Socket, reused: req.reusedSocket }));
    });
    req.on('error', reject);
  });
}

test('the e2e server keeps an idle keep-alive connection open past Node’s default timeout', async ({ baseURL }) => {
  test.setTimeout(30_000);
  const agent = new http.Agent({ keepAlive: true, maxSockets: 1 });
  try {
    const url = `${baseURL}/api/health/live`;
    const first = await get(agent, url);
    expect(first.status).toBe(200);

    let closedAfterMs: number | null = null;
    const idleSince = Date.now();
    first.socket.once('close', () => {
      closedAfterMs = Date.now() - idleSince;
    });
    await new Promise((resolve) => setTimeout(resolve, IDLE_PAST_NODE_DEFAULT_MS));
    expect(closedAfterMs, 'the server closed the idle keep-alive socket').toBeNull();

    const second = await get(agent, url);
    expect(second.status).toBe(200);
    expect(second.reused).toBe(true);
  } finally {
    agent.destroy();
  }
});
