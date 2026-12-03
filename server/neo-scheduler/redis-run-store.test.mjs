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
  assert.equal((await store.finish('lane-a:2026-12-02T16:00:00.000Z', 'completed')).status, 'completed');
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

function sharedRedis() {
  const values = new Map();
  const fetchImpl = async url => {
    const parts = new URL(url).pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const command = parts[0].toUpperCase();
    let result = null;
    if (command === 'GET') {
      result = values.get(parts[1]) ?? null;
    } else if (command === 'EVAL') {
      const script = parts[1];
      const key = parts[3];
      if (script.includes('leaseExpiresAtMs')) {
        const [serialized, ttl, nowMs] = parts.slice(4);
        const current = values.get(key);
        if (current) {
          let receipt;
          try { receipt = JSON.parse(current); } catch { result = -1; return { ok: true, json: async () => ({ result }) }; }
          if (receipt.status !== 'running' || Number(receipt.leaseExpiresAtMs || 0) > Number(nowMs)) {
            result = 0;
            return { ok: true, json: async () => ({ result }) };
          }
        }
        values.set(key, serialized);
        result = 1;
      } else {
        const [detailsJson, status, finishedAt, ttl] = parts.slice(4);
        const current = values.get(key);
        if (!current) result = 0;
        else {
          let receipt;
          try { receipt = JSON.parse(current); } catch { result = -1; return { ok: true, json: async () => ({ result }) }; }
          if (receipt.status !== 'running') result = 0;
          else {
            Object.assign(receipt, JSON.parse(detailsJson), { status, finishedAt });
            values.set(key, JSON.stringify(receipt));
            result = 1;
          }
        }
      }
    }
    return { ok: true, json: async () => ({ result }) };
  };
  return { values, fetchImpl };
}

test('Redis run store recovers expired leases across store instances and preserves terminal idempotency', async () => {
  const backend = sharedRedis();
  let clock = Date.parse('2026-12-03T16:00:00.000Z');
  const makeStore = () => createRedisRunStore({
    url: 'https://redis.example', token: 'test-token',
    fetchImpl: backend.fetchImpl, leaseSeconds: 30, now: () => new Date(clock),
  });
  const firstProcess = makeStore();
  const restartedProcess = makeStore();
  assert.equal(await firstProcess.claim('restart-run', { laneId: 'lane-a' }), true);
  assert.equal(await restartedProcess.claim('restart-run', { laneId: 'lane-a' }), false);
  clock += 31000;
  assert.equal(await restartedProcess.claim('restart-run', { laneId: 'lane-a', recovery: true }), true);
  assert.equal((await restartedProcess.get('restart-run')).recovery, true);
  await restartedProcess.finish('restart-run', 'completed', { outputCode: 'noop' });
  assert.equal(await firstProcess.claim('restart-run', { laneId: 'lane-a' }), false);
  assert.equal((await firstProcess.get('restart-run')).status, 'completed');
});

test('Redis run store fails closed on corrupt receipts and invalid lease settings', async () => {
  const backend = sharedRedis();
  const store = createRedisRunStore({ url: 'https://redis.example', token: 'test-token', fetchImpl: backend.fetchImpl });
  backend.values.set('neo:parent-agent-scheduler:runs:corrupt-run', '{bad-json');
  await assert.rejects(() => store.claim('corrupt-run', { laneId: 'lane-a' }), /corrupt/);
  assert.throws(() => createRedisRunStore({ url: 'https://redis.example', token: 'x', leaseSeconds: 10 }), /lease/);
});
