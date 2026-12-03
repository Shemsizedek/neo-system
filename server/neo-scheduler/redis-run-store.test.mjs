import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedisRunStore } from './redis-run-store.mjs';

function mockRedis() {
  const values = new Map();
  const calls = [];
  const fetchImpl = async (url, options) => {
    const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const [command, key, ...args] = parts;
    calls.push({ command, key, args, options });
    let result = null;
    if (command.toLowerCase() === 'set') {
      const exists = values.has(key);
      const nx = args.some((value) => value.toUpperCase() === 'NX');
      if (!nx || !exists) {
        values.set(key, args[0]);
        result = 'OK';
      }
    } else if (command.toLowerCase() === 'get') {
      result = values.get(key) ?? null;
    }
    return { ok: true, async json() { return { result }; } };
  };
  return { fetchImpl, calls, values };
}

test('Redis run store claims atomically and prevents duplicate run keys', async () => {
  const mock = mockRedis();
  const store = createRedisRunStore({ url: 'https://redis.example', token: 'test-token', fetchImpl: mock.fetchImpl });
  assert.equal(store.durable, true);
  assert.equal(await store.claim('lane-a:2026-12-02T16:00:00.000Z', { laneId: 'lane-a' }), true);
  assert.equal(await store.claim('lane-a:2026-12-02T16:00:00.000Z', { laneId: 'lane-a' }), false);
  const receipt = await store.get('lane-a:2026-12-02T16:00:00.000Z');
  assert.equal(receipt.status, 'running');
  assert.equal(await store.finish('lane-a:2026-12-02T16:00:00.000Z', 'completed'), receipt === null ? null : undefined);
  assert.equal((await store.get('lane-a:2026-12-02T16:00:00.000Z')).status, 'completed');
  assert.equal(mock.calls.filter((call) => call.command.toLowerCase() === 'set').length, 3);
});

test('Redis run store fails closed without credentials and rejects invalid TTL', () => {
  assert.throws(() => createRedisRunStore({ url: '', token: '' }), /requires Upstash Redis REST credentials/);
  assert.throws(() => createRedisRunStore({ url: 'https://redis.example', token: 'x', ttlSeconds: 60 }), /TTL/);
});

test('Redis run store refuses finishing unknown or already terminal receipts', async () => {
  const mock = mockRedis();
  const store = createRedisRunStore({ url: 'https://redis.example', token: 'test-token', fetchImpl: mock.fetchImpl });
  await assert.rejects(() => store.finish('missing', 'completed'), /unclaimed/);
  await store.claim('run-1', { laneId: 'lane-a' });
  await store.finish('run-1', 'failed', { errorCode: 'test' });
  await assert.rejects(() => store.finish('run-1', 'completed'), /already terminal/);
});
