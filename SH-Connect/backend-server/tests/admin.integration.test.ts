import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import test from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import { PGLiteSocketServer } from '@electric-sql/pglite-socket';

test('owner user management with a real local PostgreSQL-compatible database and sockets', async t => {
  const database = await PGlite.create({ extensions: { pgcrypto } });
  const databaseServer = new PGLiteSocketServer({ db: database, host: '127.0.0.1', port: 0 });
  await databaseServer.start();
  process.env.DATABASE_URL = `postgresql://postgres:postgres@${databaseServer.getServerConn()}/postgres`;
  process.env.JWT_ACCESS_SECRET = randomUUID() + randomUUID();
  process.env.ADMIN_PASSCODE = randomUUID() + randomUUID();
  process.env.ADMIN_USERNAME = 'owner';
  process.env.NODE_ENV = 'test';
  delete process.env.REDIS_URL;

  const { pool } = await import('../src/db/pool.js');
  pool.options.max = 1;
  const { applySchema } = await import('../src/db/applySchema.js');
  await applySchema(pool, new URL('../../database/schema.sql', import.meta.url));
  const { adminRouter } = await import('../src/routes/adminRoutes.js');
  const { requireAuth, issueAccessToken } = await import('../src/middleware/auth.js');
  const { createSocketServer } = await import('../src/socket/socketServer.js');
  const { broadcastQueue, redisConnection } = await import('../src/services/broadcastQueue.js');
  redisConnection.on('error', () => {});
  broadcastQueue.on('error', () => {});

  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRouter);
  app.get('/protected', requireAuth, (_req, res) => res.json({ allowed: true }));
  const server = app.listen(0, '127.0.0.1');
  const io = createSocketServer(server);
  app.set('io', io);
  await once(server, 'listening');
  const origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  t.after(async () => {
    await io.close();
    redisConnection.disconnect();
    await broadcastQueue.close();
    await pool.end();
    await databaseServer.stop();
    await database.close();
  });

  async function request(path: string, token?: string, body?: unknown, expected = 200) {
    const headers = new Headers();
    if (token) headers.set('Authorization', `Bearer ${token}`);
    if (body) headers.set('Content-Type', 'application/json');
    const response = await fetch(origin + path, {
      method: body ? 'POST' : 'GET', headers, body: body ? JSON.stringify(body) : undefined,
    });
    assert.equal(response.status, expected, path);
    return response.json();
  }

  const ids = Array.from({ length: 4 }, () => randomUUID());
  const statuses = ['active', 'suspended', 'active', 'deleted'];
  const names = ['Avery Local', 'Bruno Local', 'Percent Local', 'Deleted Local'];
  const usernames = ['avery', 'bruno', 'percent%user', 'deleted'];
  for (let index = 0; index < ids.length; index++) {
    await pool.query(`INSERT INTO users(id, username, email, phone_e164, phone_sha256, account_status)
      VALUES($1,$2,$3,$4,$5,$6)`, [ids[index], usernames[index], `${usernames[index]}@example.test`,
      `+1202555010${index}`, String(index).repeat(64), statuses[index]]);
    await pool.query('INSERT INTO user_profiles(user_id,full_name) VALUES($1,$2)', [ids[index], names[index]]);
  }
  const deviceId = randomUUID();
  await pool.query('INSERT INTO devices(id,user_id) VALUES($1,$2)', [deviceId, ids[0]]);
  await pool.query(`INSERT INTO auth_sessions(user_id,device_id,refresh_token_sha256,expires_at)
    VALUES($1,$2,$3,NOW()+INTERVAL '1 day')`, [ids[0], deviceId, 'a'.repeat(64)]);
  const userToken = issueAccessToken(ids[0], deviceId);
  let ownerToken = '';

  await t.test('owner authentication protects user records and action routes', async () => {
    await request('/api/admin/users', undefined, undefined, 401);
    await request('/api/admin/integrations/redis-test', undefined, {}, 401);
    await request('/api/admin/users', userToken, undefined, 403);
    await request('/api/admin/users', 'invalid', undefined, 401);
    await request('/api/admin/login', undefined, { username: 'owner', passcode: 'incorrect' }, 401);
    const login = await request('/api/admin/login', undefined, { username: 'owner', passcode: process.env.ADMIN_PASSCODE });
    assert.equal(typeof login.token, 'string');
    assert.equal(login.passcode, undefined);
    ownerToken = login.token;
    await request(`/api/admin/users/${ids[0]}/suspend`, userToken, { suspend: true }, 403);
  });

  await t.test('list, pagination and literal search return only intended account fields', async () => {
    const first = await request('/api/admin/users?pageSize=2', ownerToken);
    assert.equal(first.total, 4);
    assert.equal(first.users.length, 2);
    const second = await request('/api/admin/users?pageSize=2&page=2', ownerToken);
    assert.equal(new Set([...first.users, ...second.users].map(user => user.id)).size, 4);
    for (const query of ['AVERY', 'Avery Local', 'avery@example.test', '+12025550100']) {
      const found = await request(`/api/admin/users?q=${encodeURIComponent(query)}`, ownerToken);
      assert.equal(found.users.length, 1);
      assert.equal(found.users[0].id, ids[0]);
      assert.equal(found.users[0].registeredDevices, 1);
      assert.deepEqual(Object.keys(found.users[0]).sort(),
        ['id','username','email','phoneNumber','fullName','status','createdAt','registeredDevices'].sort());
    }
    assert.equal((await request('/api/admin/users?q=%25', ownerToken)).total, 1);
    assert.equal((await request(`/api/admin/users?q=${encodeURIComponent("' OR 1=1 --")}`, ownerToken)).total, 0);
    assert.equal((await request('/api/admin/users?status=suspended', ownerToken)).users[0].id, ids[1]);
    await request('/api/admin/users?pageSize=101', ownerToken, undefined, 400);
    await request('/api/admin/users?page=0', ownerToken, undefined, 400);
    await request('/api/admin/users?status=unknown', ownerToken, undefined, 400);
  });

  await t.test('overview distinguishes unavailable queue counts and account states', async () => {
    const overview = await request('/api/admin/overview', ownerToken);
    assert.equal(overview.totalUsers, 4);
    assert.equal(overview.activeUsers, 2);
    assert.equal(overview.suspendedUsers, 1);
    assert.equal(overview.connectedDevices, 1);
    assert.equal(overview.broadcastQueue.status, 'not_configured');
    assert.equal(overview.broadcastQueue.waiting, null);
    assert.deepEqual(overview.broadcastDelivery, { engine: 'postgresql', redisWorkerUsed: false });
    assert.equal(overview.callSignalingStatus, 'stun_only_or_unconfigured');
    await request('/api/admin/integrations/redis-test', ownerToken, {}, 503);
    assert.ok(overview.generatedAt);
  });

  await t.test('queue failure stays unavailable while verified empty counts stay zero', async () => {
    redisConnection.disconnect();
    const previousStatus = redisConnection.status;
    redisConnection.status = 'ready';
    const readCounts = t.mock.method(broadcastQueue, 'getJobCounts', async () => {
      throw new Error('Injected local queue failure');
    });
    try {
      const failed = await request('/api/admin/overview', ownerToken);
      assert.equal(failed.broadcastQueue.status, 'unavailable');
      assert.equal(failed.broadcastQueue.waiting, null);
      readCounts.mock.mockImplementation(async () => ({ waiting: 0, active: 0, failed: 0 }));
      const empty = await request('/api/admin/overview', ownerToken);
      assert.equal(empty.broadcastQueue.status, 'connected');
      assert.equal(empty.broadcastQueue.waiting, 0);
    } finally {
      readCounts.mock.restore();
      redisConnection.status = previousStatus;
    }
  });

  await t.test('invalid, missing, deleted and concurrently changed accounts are handled safely', async () => {
    await request('/api/admin/users/invalid/suspend', ownerToken, { suspend: true }, 400);
    await request(`/api/admin/users/${randomUUID()}/suspend`, ownerToken, { suspend: true }, 404);
    await request(`/api/admin/users/${ids[3]}/suspend`, ownerToken, { suspend: false }, 409);
    await request(`/api/admin/users/${ids[0]}/suspend`, ownerToken, { suspend: true, expectedStatus: 'suspended' }, 409);
    assert.equal((await pool.query('SELECT account_status FROM users WHERE id=$1', [ids[0]])).rows[0].account_status, 'active');
  });

  await t.test('block closes a real socket and denies API access, unblock restores access', async () => {
    const websocket = new WebSocket(origin.replace('http:', 'ws:') + '/socket.io/?EIO=4&transport=websocket');
    const connected = new Promise<void>((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Socket handshake timed out')), 5000);
      websocket.addEventListener('message', ({ data }) => {
        const packet = String(data);
        if (packet.startsWith('0{')) websocket.send('40' + JSON.stringify({ token: userToken }));
        if (packet === '2') websocket.send('3');
        if (packet.startsWith('40')) { clearTimeout(timeout); resolve(); }
      });
    });
    await connected;
    await request('/protected', userToken);
    const closed = once(websocket, 'close');
    const blocked = await request(`/api/admin/users/${ids[0]}/suspend`, ownerToken, { suspend: true, expectedStatus: 'active' });
    assert.equal(blocked.user.status, 'suspended');
    await Promise.race([closed, new Promise((_, reject) => {
      const timer = setTimeout(() => reject(new Error('Blocked socket remained connected')), 5000);
      timer.unref();
    })]);
    await request('/protected', userToken, undefined, 403);
    const unblocked = await request(`/api/admin/users/${ids[0]}/suspend`, ownerToken, { suspend: false, expectedStatus: 'suspended' });
    assert.equal(unblocked.user.status, 'active');
    await request('/protected', userToken);
    assert.equal((await pool.query('SELECT COUNT(*)::int AS total FROM users')).rows[0].total, 4);
  });
});
