import test from 'node:test';
import assert from 'node:assert/strict';
import {
  cronMatches,
  dueLanes,
  validateSchedulerRegistry,
  createMemoryRunStore,
  dispatchDueLanes,
} from './scheduler.mjs';

const baseRegistry = () => ({
  schemaVersion: 1,
  parentAgents: [
    { id: 'neo-social-media-agent', name: 'NEO Social Media Agent', status: 'active' },
    { id: 'neo-advocate-agent', name: 'NEO Advocate Agent', status: 'paused' },
    { id: 'neosync-temple-agent', name: 'NEOsync Temple Agent', status: 'active' },
    { id: 'neo-system-health-agent', name: 'NEO System Health Agent', status: 'paused' },
    { id: 'neo-market-agent', name: 'NEO Market Agent', status: 'active' },
  ],
  lanes: [{
    id: 'test-lane',
    parentId: 'neosync-temple-agent',
    purpose: 'test-only no-op lane',
    handler: 'noop',
    sourceOfTruth: 'test fixture',
    destinations: [],
    approvalClass: 'A',
    killSwitch: 'NEO_TEST_LANE_ENABLED',
    auditDestination: 'test-memory',
    status: 'active',
    timeZone: 'America/Chicago',
    cadence: { type: 'cron', expression: '*/5 * * * *' },
    resourceLimits: { timeoutSeconds: 5 },
  }],
});

test('parses and matches five-field cron cadence', () => {
  assert.equal(cronMatches('*/15 8-18 * * 1-5', new Date('2026-12-02T15:30:00Z'), 'America/Chicago'), true);
  assert.equal(cronMatches('*/15 8-18 * * 1-5', new Date('2026-12-05T15:30:00Z'), 'America/Chicago'), false);
});

test('evaluates lane cadence in its IANA timezone', () => {
  const registry = baseRegistry();
  assert.equal(dueLanes(registry, new Date('2026-12-02T16:05:00Z')).length, 1);
  assert.equal(dueLanes(registry, new Date('2026-12-02T16:06:00Z')).length, 0);
});

test('handles spring-forward and fall-back local clock transitions', () => {
  // Chicago skips 02:00–02:59 on spring-forward day.
  assert.equal(cronMatches('30 2 * * *', new Date('2026-03-08T08:30:00Z'), 'America/Chicago'), false);
  // Both fall-back 01:30 instants match local-clock cron semantics.
  assert.equal(cronMatches('30 1 * * *', new Date('2026-11-01T06:30:00Z'), 'America/Chicago'), true);
  assert.equal(cronMatches('30 1 * * *', new Date('2026-11-01T07:30:00Z'), 'America/Chicago'), true);
});

test('rejects noncanonical parent lists and malformed cadence', () => {
  const registry = baseRegistry();
  registry.parentAgents.pop();
  assert.throws(() => validateSchedulerRegistry(registry), /exactly the five canonical parent agents/);
  const invalid = baseRegistry();
  invalid.lanes[0].cadence.expression = '61 * * * *';
  assert.throws(() => validateSchedulerRegistry(invalid), /out-of-range/);
});

test('rejects unknown parent, missing kill switch, and unsupported schedule types', () => {
  const unknown = baseRegistry();
  unknown.lanes[0].parentId = 'rogue-parent';
  assert.throws(() => validateSchedulerRegistry(unknown), /unknown parent/);
  const noSwitch = baseRegistry();
  noSwitch.lanes[0].killSwitch = 'bad-name!';
  assert.throws(() => validateSchedulerRegistry(noSwitch), /invalid kill switch/);
  const interval = baseRegistry();
  interval.lanes[0].cadence = { type: 'interval', minutes: 5 };
  assert.throws(() => validateSchedulerRegistry(interval), /only five-field cron cadence/);
});

test('dispatcher fails closed when kill switch is off and suppresses duplicate run keys', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  let calls = 0;
  const options = {
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => { calls += 1; return { ok: true }; } },
    runStore: store,
    authorize: async () => ({ allowed: true }),
    audit: async () => {},
    env: {},
  };
  assert.equal((await dispatchDueLanes(options))[0].status, 'kill_switch_off');
  assert.equal(calls, 0);
  options.env.NEO_TEST_LANE_ENABLED = 'true';
  assert.equal((await dispatchDueLanes(options))[0].status, 'completed');
  assert.equal((await dispatchDueLanes(options))[0].status, 'duplicate_skipped');
  assert.equal(calls, 1);
});

test('dispatcher rejects missing authorization preflight and records failure', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  const results = await dispatchDueLanes({
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => ({ ok: true }) },
    runStore: store,
    authorize: async () => ({ allowed: false }),
    audit: async () => {},
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  });
  assert.equal(results[0].status, 'failed');
  assert.equal(store.list()[0].status, 'failed');
});

test('enforces timeout even when a handler ignores AbortSignal', async () => {
  const registry = baseRegistry();
  registry.lanes[0].resourceLimits.timeoutSeconds = 1;
  const store = createMemoryRunStore();
  const results = await dispatchDueLanes({
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => new Promise(() => {}) },
    runStore: store,
    authorize: async () => ({ allowed: true }),
    audit: async () => {},
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  });
  assert.equal(results[0].status, 'failed');
  assert.equal(results[0].error, 'lane execution timed out');
  assert.equal(store.list()[0].errorCode, 'timeout');
});

test('production dispatch requires a durable audit sink before any handler can run', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  let calls = 0;
  const options = {
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => { calls += 1; return { ok: true }; } },
    runStore: store,
    authorize: async () => ({ allowed: true }),
    audit: async () => {},
    requireDurableAudit: true,
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  };
  await assert.rejects(() => dispatchDueLanes(options), /durable audit sink is required/);
  assert.equal(calls, 0);
});

test('dispatcher records an authorized start before invoking a handler', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  const events = [];
  let calls = 0;
  const audit = async event => { events.push(event.event); };
  const results = await dispatchDueLanes({
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => { calls += 1; return { ok: true }; } },
    runStore: store,
    authorize: async () => ({ allowed: true }),
    audit,
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  });
  assert.equal(results[0].status, 'completed');
  assert.equal(calls, 1);
  assert.deepEqual(events, ['lane.started', 'lane.completed']);
});

test('audit outage blocks handler execution before side effects', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  let calls = 0;
  const results = await dispatchDueLanes({
    registry,
    now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => { calls += 1; } },
    runStore: store,
    authorize: async () => ({ allowed: true }),
    audit: async event => { if (event.event === 'lane.started') throw new Error('audit unavailable'); },
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  });
  assert.equal(results[0].status, 'failed');
  assert.equal(calls, 0);
});

test('staging dispatch requires a verified Relay receipt before the handler', async () => {
  const registry = baseRegistry();
  const store = createMemoryRunStore();
  const events = [];
  let calls = 0;
  const results = await dispatchDueLanes({
    registry, now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => { calls += 1; return { dryRun: true }; } },
    runStore: store,
    authorizationContext: async () => ({
      mission: { id: 'synthetic-mission-1' }, destination: 'staging-only',
      approval: { id: 'synthetic-approval' },
      artifact: { sha256: 'a'.repeat(64), content: 'synthetic-only' },
      correlationId: 'synthetic-correlation-1',
    }),
    authorize: async () => ({ allowed: true }),
    relayGate: async context => {
      events.push('relay');
      assert.equal(context.mission.id, 'synthetic-mission-1');
      return { accepted: true, receiptId: 'synthetic-relay-receipt' };
    },
    requireRelayReceipt: true,
    audit: async event => { events.push(event.event); },
    env: { NEO_TEST_LANE_ENABLED: 'true' },
  });
  assert.equal(results[0].status, 'completed');
  assert.equal(calls, 1);
  assert.deepEqual(events, ['relay', 'lane.started', 'lane.completed']);
});

test('missing Relay receipt or Relay outage prevents staging handler execution', async () => {
  for (const relayGate of [
    async () => ({ accepted: false }),
    async () => { throw new Error('relay unavailable'); },
  ]) {
    const registry = baseRegistry();
    const store = createMemoryRunStore();
    let calls = 0;
    const results = await dispatchDueLanes({
      registry, now: new Date('2026-12-02T16:05:00Z'),
      handlers: { noop: async () => { calls += 1; } },
      runStore: store,
      authorizationContext: async () => ({
        mission: { id: 'synthetic-mission-2' }, destination: 'staging-only',
        artifact: { sha256: 'b'.repeat(64), content: 'synthetic-only' },
      }),
      authorize: async () => ({ allowed: true }),
      relayGate, requireRelayReceipt: true,
      audit: async () => {},
      env: { NEO_TEST_LANE_ENABLED: 'true' },
    });
    assert.equal(results[0].status, 'failed');
    assert.equal(calls, 0);
  }
});

test('production-style staging dispatch cannot omit the Relay gate', async () => {
  await assert.rejects(() => dispatchDueLanes({
    registry: baseRegistry(), now: new Date('2026-12-02T16:05:00Z'),
    handlers: { noop: async () => ({}) }, runStore: createMemoryRunStore(),
    authorize: async () => ({ allowed: true }), audit: async () => {},
    requireRelayReceipt: true, env: { NEO_TEST_LANE_ENABLED: 'true' },
  }), /Relay intake receipt required/);
});
