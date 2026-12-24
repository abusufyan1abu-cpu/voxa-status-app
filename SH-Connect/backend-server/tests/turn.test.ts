import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac, randomUUID } from 'node:crypto';
import { config } from '../src/config/env.js';
import { callIceConfiguration, turnProvider } from '../src/services/turnService.js';

test('TURN provider compatibility, privacy, bounded responses and credential isolation', async t => {
  const previous = { domain: process.env.METERED_TURN_DOMAIN, key: process.env.METERED_TURN_API_KEY,
    url: config.turnServerUrl, secret: config.turnSharedSecret };
  t.after(() => {
    for (const [name, value] of Object.entries({ METERED_TURN_DOMAIN: previous.domain, METERED_TURN_API_KEY: previous.key })) {
      if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    config.turnServerUrl = previous.url; config.turnSharedSecret = previous.secret;
  });
  delete process.env.METERED_TURN_DOMAIN; delete process.env.METERED_TURN_API_KEY;
  config.turnServerUrl = ''; config.turnSharedSecret = '';

  await t.test('unconfigured normal calls retain STUN; relay-only fails explicitly', async () => {
    assert.equal(turnProvider(), null);
    const result = await callIceConfiguration('test-user', false);
    assert.equal(result.iceTransportPolicy, 'all');
    assert.equal(result.iceServers.length, 1);
    await assert.rejects(callIceConfiguration('test-user', true), /not configured/);
  });

  await t.test('a URL without a shared secret is not advertised as configured', () => {
    config.turnServerUrl = 'turn:relay.example.test:3478';
    assert.equal(turnProvider(), null);
  });

  await t.test('existing coturn time-limited credentials and privacy remain compatible', async () => {
    config.turnSharedSecret = randomUUID();
    const result = await callIceConfiguration('test-user', true);
    assert.equal(turnProvider(), 'coturn');
    assert.equal(result.iceTransportPolicy, 'relay');
    assert.equal(result.iceServers.length, 1);
    const server = result.iceServers[0];
    assert.equal(server.credential, createHmac('sha1', config.turnSharedSecret).update(server.username!).digest('base64'));
    assert.ok(Number(server.username!.split(':')[0]) > Date.now() / 1000 + 3500);
    config.turnServerUrl = ''; config.turnSharedSecret = '';
  });

  await t.test('provider domain restrictions prevent requests to arbitrary hosts', () => {
    process.env.METERED_TURN_API_KEY = randomUUID();
    for (const domain of ['localhost', '127.0.0.1', 'sample.metered.live.attacker.test', 'https://sample.metered.live', 'sample.metered.live/path']) {
      process.env.METERED_TURN_DOMAIN = domain;
      assert.equal(turnProvider(), null);
    }
  });

  const payload = [{ urls: 'stun:global.relay.metered.ca:80' },
    { urls: ['turn:global.relay.metered.ca:80', 'turns:global.relay.metered.ca:443?transport=tcp'], username: 'test-relay-user', credential: 'test-relay-password' }];

  await t.test('managed provider credential fetch is cached and server API key stays private', async () => {
    process.env.METERED_TURN_DOMAIN = 'zevq-test.metered.live';
    const apiKey = process.env.METERED_TURN_API_KEY!;
    const fetchMock = t.mock.method(globalThis, 'fetch', async (input: URL | string, init?: RequestInit) => {
      const url = new URL(input);
      assert.equal(url.origin, 'https://zevq-test.metered.live');
      assert.equal(url.searchParams.get('apiKey'), apiKey);
      assert.equal(init?.redirect, 'error');
      return Response.json(payload);
    });
    try {
      const [normal, privateCall] = await Promise.all([callIceConfiguration('user-one', false), callIceConfiguration('user-two', true)]);
      assert.equal(fetchMock.mock.callCount(), 1);
      assert.equal(turnProvider(), 'metered');
      assert.equal(normal.iceServers.length, 2);
      assert.equal(privateCall.iceServers.length, 1);
      assert.equal(privateCall.iceTransportPolicy, 'relay');
      assert.ok(!JSON.stringify(normal).includes(apiKey));
      assert.ok(!JSON.stringify(privateCall).includes('stun:'));
    } finally { fetchMock.mock.restore(); }
  });

  await t.test('provider errors do not leak URLs or keys and do not downgrade relay-only calls', async () => {
    process.env.METERED_TURN_API_KEY = randomUUID();
    const fetchMock = t.mock.method(globalThis, 'fetch', async () => { throw new Error('sensitive URL and key'); });
    try {
      await assert.rejects(callIceConfiguration('test-user', true), { message: 'TURN provider unavailable.' });
    } finally { fetchMock.mock.restore(); }
  });

  await t.test('invalid provider responses cannot advertise a working relay', async () => {
    for (const body of [[], [{ urls: 'stun:relay.example.test:3478' }],
      [{ urls: 'turn:relay.example.test:3478', username: 'missing-password' }],
      [{ urls: 'https://attacker.example.test', username: 'u', credential: 'p' }]]) {
      process.env.METERED_TURN_API_KEY = randomUUID();
      const fetchMock = t.mock.method(globalThis, 'fetch', async () => Response.json(body));
      try { await assert.rejects(callIceConfiguration('test-user', false), /unavailable/); }
      finally { fetchMock.mock.restore(); }
    }
  });
});
