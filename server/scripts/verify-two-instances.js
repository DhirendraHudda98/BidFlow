/**
 * Two-instance Socket.IO + Redis adapter verification script.
 * Usage: REDIS_URL=redis://localhost:6379 node scripts/verify-two-instances.js
 */
const http = require('http');
const { Server } = require('socket.io');
const { createAdapter } = require('@socket.io/redis-adapter');
const Redis = require('ioredis');
const { io: ioClient } = require('socket.io-client');

async function main() {
  const redisUrl = process.env.REDIS_URL;
  if (!redisUrl) {
    console.error('Set REDIS_URL to run the two-instance Redis adapter proof.');
    process.exit(1);
  }

  const pub1 = new Redis(redisUrl);
  const sub1 = pub1.duplicate();
  const pub2 = new Redis(redisUrl);
  const sub2 = pub2.duplicate();

  const server1 = http.createServer();
  const server2 = http.createServer();

  const io1 = new Server(server1, { adapter: createAdapter(pub1, sub1) });
  const io2 = new Server(server2, { adapter: createAdapter(pub2, sub2) });

  io1.on('connection', (s) => {
    s.on('join', (room) => s.join(room));
  });
  io2.on('connection', (s) => {
    s.on('join', (room) => s.join(room));
  });

  await new Promise((r) => server1.listen(0, r));
  await new Promise((r) => server2.listen(0, r));

  const port1 = server1.address().port;
  const port2 = server2.address().port;

  const client1 = ioClient(`http://localhost:${port1}`, { transports: ['websocket'] });
  const client2 = ioClient(`http://localhost:${port2}`, { transports: ['websocket'] });

  await Promise.all([
    new Promise((r) => client1.on('connect', r)),
    new Promise((r) => client2.on('connect', r)),
  ]);

  client1.emit('join', 'auction:sync-test');
  client2.emit('join', 'auction:sync-test');
  await new Promise((r) => setTimeout(r, 200));

  const received = new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('Timed out waiting for cross-instance event')), 3000);
    client2.once('bid:new', (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });

  io1.to('auction:sync-test').emit('bid:new', { currentPrice: 999, fromInstance: 1 });
  const payload = await received;
  console.log('Cross-instance sync verified:', payload);

  client1.disconnect();
  client2.disconnect();
  io1.close();
  io2.close();
  await Promise.all([pub1.quit(), sub1.quit(), pub2.quit(), sub2.quit()]);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
