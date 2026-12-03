import test from 'node:test';
import assert from 'node:assert/strict';
import { dispatchDueLanes, createMemoryRunStore, validateSchedulerRegistry, NEO_PARENT_AGENT_IDS } from './scheduler.mjs';
import { createStagingNoopRegistry, createStagingNoopHandlers, NEO_STAGING_NOOP_LANE_ID } from './staging-harness.mjs';

test('staging harness contains exactly five canonical parents and one synthetic no-op lane', () => {
  const registry = createStagingNoopRegistry();
  assert.equal(validateSchedulerRegistry(registry), true);
  assert.deepEqual(registry.parentAgents.map(item => item.id), [...NEO_PARENT_AGENT_IDS]);
  assert.equal(registry.lanes.length, 1);
  assert.equal(registry.lanes[0].id, NEO_STAGING_NOOP_LANE_ID);
  assert.equal(registry.lanes[0].destinations.includes('staging-only'), true);
});

test('no-op handlers cannot be constructed outside isolated staging mode', () => {
  assert.throws(() => createStagingNoopHandlers(), /isolated staging mode/);
  assert.throws(() => createStagingNoopHandlers({ stagingMode: true, externalSideEffects: true }), /isolated staging mode/);
});

test('synthetic dry-run dispatch requires auth, durable audit contract, and Relay receipt', async () => {
  const registry = createStagingNoopRegistry();
  const handlers = createStagingNoopHandlers({ stagingMode: true, externalSideEffects: false });
  const auditEvents = [];
  const audit = async event => { auditEvents.push(event); };
  audit.durable = true;
  const result = await dispatchDueLanes({
    registry,
    now: new Date('2026-12-03T16:05:00.000Z'),
    handlers,
    runStore: createMemoryRunStore(),
    authorizationContext: async () => ({
      mission: { id: 'synthetic-mission' },
      destination: 'staging-only',
      artifact: { sha256: 'c'.repeat(64), content: 'synthetic artifact only' },
      correlationId: 'synthetic-correlation',
    }),
    authorize: async () => ({ allowed: true, destination: 'staging-only' }),
    relayGate: async () => ({ accepted: true, receiptId: 'synthetic-receipt' }),
    requireRelayReceipt: true,
    requireDurableAudit: true,
    audit,
    env: { NEO_SCHEDULER_STAGING_NOOP_ENABLED: 'true' },
  });
  assert.equal(result[0].status, 'completed');
  assert.deepEqual(result[0].output, {
    dryRun: true, sideEffects: false,
    laneId: NEO_STAGING_NOOP_LANE_ID,
    parentId: 'neo-social-media-agent',
    outcome: 'synthetic_noop_completed',
  });
  assert.equal(auditEvents[0].event, 'lane.started');
  assert.equal(auditEvents[0].relayReceiptId, 'synthetic-receipt');
  assert.equal(auditEvents[1].event, 'lane.completed');
});
