import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { once } from 'node:events';
import * as net from 'node:net';
import { Ipc } from '../../src/utils/ipc';

async function createSocketPair() {
  const server = net.createServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');

  const address = server.address();

  if (!address || typeof address === 'string')
    throw new Error('Could not allocate a port for the IPC test pair.');

  const socket = net.connect({ host: '127.0.0.1', port: address.port });
  const [connection] = await once(server, 'connection');

  return {
    a: new Ipc(connection),
    b: new Ipc(socket),
    connection,
    close: () => {
      connection.destroy();
      socket.destroy();
      server.close();
    }
  };
}

describe('Ipc', () => {
  let pair: Awaited<ReturnType<typeof createSocketPair>>;

  beforeEach(async () => {
    pair = await createSocketPair();
  });

  afterEach(() => {
    pair.close();
  });

  it('round-trips objects with Dates, Maps, and nested structures', async () => {
    const sent = {
      when: new Date('2026-01-01T00:00:00Z'),
      lookup: new Map([['key', 'value']]),
      nested: { list: [1, 2, 3], flag: null }
    };
    const received = new Promise((resolve) => pair.a.on('message', resolve));
    pair.b.send(sent);
    await expect(received).resolves.toEqual(sent);
  });

  it('delivers messages in send order', async () => {
    const received: unknown[] = [];
    const all = new Promise<void>((resolve) => {
      pair.a.on('message', (message) => {
        received.push(message);
        if (received.length === 10) resolve();
      });
    });

    for (let i = 0; i < 10; i++) {
      pair.b.send({ i });
    }

    await all;
    expect(received).toEqual(Array.from({ length: 10 }, (_, i) => ({ i })));
  });

  it('reassembles a large message fragmented across TCP chunks', async () => {
    const big = { data: 'x'.repeat(1024 * 1024) };
    const received = new Promise((resolve) => pair.a.on('message', resolve));
    pair.b.send(big);
    await expect(received).resolves.toEqual(big);
  });

  it('carries messages in both directions simultaneously', async () => {
    const gotA = new Promise((resolve) => pair.a.on('message', resolve));
    const gotB = new Promise((resolve) => pair.b.on('message', resolve));

    pair.b.send({ from: 'b' });
    pair.a.send({ from: 'a' });

    await expect(gotA).resolves.toEqual({ from: 'b' });
    await expect(gotB).resolves.toEqual({ from: 'a' });
  });

  it('emits exit when the other end closes', async () => {
    const closed = new Promise((resolve) => pair.a.on('exit', resolve));
    pair.b.close();
    await closed;
  });

  it('passes a socket error to its error listener once, without also throwing', async () => {
    const exited = new Promise((resolve) => pair.a.on('exit', resolve));
    const errors: unknown[] = [];
    pair.a.on('error', (error) => errors.push(error));

    pair.connection.destroy(new Error('read ECONNRESET'));
    await exited;

    expect(errors).toEqual([new Error('read ECONNRESET')]);
  });

  it('drops a socket error when nobody listens for it', async () => {
    const exited = new Promise((resolve) => pair.a.on('exit', resolve));

    pair.connection.destroy(new Error('read ECONNRESET'));
    await exited;
  });
});
