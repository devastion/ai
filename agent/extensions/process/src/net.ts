import { createConnection } from 'node:net';

const CONNECT_TIMEOUT_MS = 1000;

/** True when `host:port` accepts a TCP connection. Never rejects. */
export async function tcpConnect(host: string, port: number): Promise<boolean> {
  const { promise, resolve } = Promise.withResolvers<boolean>();
  const socket = createConnection({ host, port });
  socket.setTimeout(CONNECT_TIMEOUT_MS);
  socket.once('connect', () => {
    resolve(true);
  });
  socket.once('timeout', () => {
    resolve(false);
  });
  socket.once('error', () => {
    resolve(false);
  });
  const open = await promise;
  socket.destroy();
  return open;
}
