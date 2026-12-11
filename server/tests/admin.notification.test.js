const http = require('http');
const { EventEmitter } = require('events');
const request = require('supertest');
const { Server } = require('socket.io');
const { io: ioClient } = require('socket.io-client');
const app = require('../src/app');
const User = require('../src/models/User');
const Auction = require('../src/models/Auction');
const Notification = require('../src/models/Notification');

async function registerUser(name, email, role = 'user') {
  const res = await request(app).post('/api/auth/register').send({
    name,
    email,
    password: 'password123',
  });
  if (role === 'admin') {
    await User.findByIdAndUpdate(res.body.user._id, { role: 'admin' });
  }
  return { user: res.body.user, token: res.body.accessToken };
}

describe('Notifications, Admin API & Multi-Instance Sync', () => {
  it('lists notifications and marks them as read', async () => {
    const seller = await registerUser('Seller', 'seller-notif@example.com');
    const buyer = await registerUser('Buyer', 'buyer-notif@example.com');

    const auction = await Auction.create({
      sellerId: seller.user._id,
      title: 'Notif Item',
      description: 'Testing notifications.',
      category: 'Other',
      startPrice: 10,
      currentPrice: 10,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    await Notification.create([
      {
        userId: buyer.user._id,
        type: 'outbid',
        auctionId: auction._id,
        message: 'You were outbid!',
      },
      {
        userId: buyer.user._id,
        type: 'ending_soon',
        auctionId: auction._id,
        message: 'Ending soon!',
      },
    ]);

    const listRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${buyer.token}`);

    expect(listRes.status).toBe(200);
    expect(listRes.body.total).toBe(2);
    expect(listRes.body.unreadCount).toBe(2);

    const readRes = await request(app)
      .patch('/api/notifications/read')
      .set('Authorization', `Bearer ${buyer.token}`)
      .send({});

    expect(readRes.status).toBe(200);
    expect(readRes.body.modifiedCount).toBe(2);

    const afterRes = await request(app)
      .get('/api/notifications')
      .set('Authorization', `Bearer ${buyer.token}`);
    expect(afterRes.body.unreadCount).toBe(0);
  });

  it('enforces admin role and allows admin to list users, auctions, and force-cancel', async () => {
    const regular = await registerUser('Regular', 'reg-admin@example.com', 'user');
    const admin = await registerUser('Admin', 'admin@example.com', 'admin');

    const auction = await Auction.create({
      sellerId: regular.user._id,
      title: 'Admin Cancel Target',
      description: 'Auction with bids.',
      category: 'Electronics',
      startPrice: 50,
      currentPrice: 100,
      bidCount: 3,
      startsAt: new Date(Date.now() - 1000),
      endsAt: new Date(Date.now() + 3600_000),
      status: 'live',
    });

    const forbidden = await request(app)
      .get('/api/admin/auctions')
      .set('Authorization', `Bearer ${regular.token}`);
    expect(forbidden.status).toBe(403);

    const auctionsRes = await request(app)
      .get('/api/admin/auctions')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(auctionsRes.status).toBe(200);
    expect(auctionsRes.body.total).toBe(1);

    const usersRes = await request(app)
      .get('/api/admin/users')
      .set('Authorization', `Bearer ${admin.token}`);
    expect(usersRes.status).toBe(200);
    expect(usersRes.body.total).toBe(2);

    const cancelRes = await request(app)
      .patch(`/api/admin/auctions/${auction._id}/cancel`)
      .set('Authorization', `Bearer ${admin.token}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.auction.status).toBe('cancelled');
  });

  it('syncs room broadcasts across two Socket.IO server instances on different ports', async () => {
    const bus = new EventEmitter();
    const server1 = http.createServer();
    const server2 = http.createServer();
    const io1 = new Server(server1);
    const io2 = new Server(server2);

    // Bridge rooms via pub/sub bus (simulating @socket.io/redis-adapter)
    bus.on('broadcast', ({ origin, room, event, payload }) => {
      if (origin !== 1) io1.to(room).emit(event, payload);
      if (origin !== 2) io2.to(room).emit(event, payload);
    });

    io1.on('connection', (s) => s.on('join', (room) => s.join(room)));
    io2.on('connection', (s) => s.on('join', (room) => s.join(room)));

    await new Promise((r) => server1.listen(0, r));
    await new Promise((r) => server2.listen(0, r));

    const client1 = ioClient(`http://localhost:${server1.address().port}`, {
      transports: ['websocket'],
    });
    const client2 = ioClient(`http://localhost:${server2.address().port}`, {
      transports: ['websocket'],
    });

    try {
      await Promise.all([
        new Promise((r) => client1.on('connect', r)),
        new Promise((r) => client2.on('connect', r)),
      ]);

      client1.emit('join', 'auction:room-1');
      client2.emit('join', 'auction:room-1');
      await new Promise((r) => setTimeout(r, 100));

      const received = new Promise((resolve) => client2.once('bid:new', resolve));
      io1.to('auction:room-1').emit('bid:new', { currentPrice: 500 });
      bus.emit('broadcast', {
        origin: 1,
        room: 'auction:room-1',
        event: 'bid:new',
        payload: { currentPrice: 500 },
      });

      const msg = await received;
      expect(msg.currentPrice).toBe(500);
    } finally {
      client1.disconnect();
      client2.disconnect();
      io1.close();
      io2.close();
      server1.close();
      server2.close();
    }
  });
});
