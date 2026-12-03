import test from 'node:test';
import assert from 'node:assert/strict';
import { createRedisAuditSink, createSchedulerAuthorizer, createSchedulerRelayGate } from './security-adapters.mjs';

const base = {
  request: { headers: { authorization: 'Bearer trusted' } },
  lane: { id: 'social-posts', destinations: ['world-bulletin'], approvalClass: 'B' },
  parent: { id: 'neo-social-media-agent' },
  mission: { id: 'mission-123' },
  destination: 'world-bulletin',
  approval: { token: 'opaque' },
};
const claims = { sub: 'immutable-subject-1', iss: 'https://pass.holytemples.org', aud: 'neo-scheduler', scope: 'scheduler:dispatch', exp: 2000000000 };

function authorizer(overrides = {}) {
  return createSchedulerAuthorizer({
    issuer: 'https://pass.holytemples.org',
    now: () => new Date('2026-12-03T15:00:00.000Z'),
    resolveTrustedIdentity: async () => ({ subject: claims.sub, claims }),
    loadGrant: async () => ({ id: 'grant-1', subject: claims.sub, audience: 'neo-scheduler', scope: 'scheduler:dispatch', status: 'active', expiresAt: '2027-01-01T00:00:00.000Z', parentIds: ['neo-social-media-agent'], laneIds: ['social-posts'] }),
    verifyApproval: async ({ subject, missionId, parentId, laneId, destination, approvalClass }) => ({ valid: true, id: 'approval-1', subject, missionId, parentId, laneId, destination, approvalClass, expiresAt: '2026-12-04T00:00:00.000Z' }),
    ...overrides,
  });
}

test('scheduler authorization requires trusted identity, exact grant, and mission-bound approval', async () => {
  const result = await authorizer()(base);
  assert.equal(result.allowed, true);
  assert.equal(result.subject, claims.sub);
  assert.equal(result.missionId, base.mission.id);
});

test('scheduler authorization rejects caller-supplied subject and wrong audience', async () => {
  const resolveTrustedIdentity = async () => ({ subject: 'attacker', claims: { ...claims, sub: 'victim', aud: 'other-service' } });
  const result = await authorizer({ resolveTrustedIdentity })(base);
  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'trusted_service_identity_invalid');
});

test('scheduler authorization rejects missing or revoked grants', async () => {
  for (const grant of [null, { id: 'g', subject: claims.sub, audience: 'neo-scheduler', scope: 'scheduler:dispatch', status: 'active', revokedAt: '2026-12-03T00:00:00Z', expiresAt: '2027-01-01T00:00:00Z', parentIds: ['neo-social-media-agent'], laneIds: ['social-posts'] }]) {
    const result = await authorizer({ loadGrant: async () => grant })(base);
    assert.equal(result.allowed, false);
    assert.equal(result.reasonCode, 'scheduler_service_grant_missing_or_revoked');
  }
});

test('scheduler authorization rejects stale or misbound mission approval', async () => {
  const result = await authorizer({ verifyApproval: async () => ({ valid: true, id: 'old', subject: 'other', missionId: 'other', destination: 'elsewhere', approvalClass: 'A', expiresAt: '2026-12-04T00:00:00Z' }) })(base);
  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'mission_approval_missing_or_stale');
});

test('scheduler authorization rejects ambiguous or unregistered destination', async () => {
  const result = await authorizer()({ ...base, destination: 'unknown' });
  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'mission_or_destination_invalid');
});

test('Relay gate submits only artifact metadata and requires a matching verifiable receipt', async () => {
  let submitted;
  const gate = createSchedulerRelayGate({
    intake: async (request, options) => { submitted = { request, options }; return { receipt: 'opaque' }; },
    verifyReceipt: async (_receipt, request) => ({ valid: true, receiptId: 'relay-1', artifactHash: request.artifactHash, missionId: request.missionId, destination: request.destination, parentId: request.parentId, laneId: request.laneId, approvalClass: request.approvalClass, correlationId: request.correlationId }),
  });
  const result = await gate({ ...base, artifact: { sha256: 'a'.repeat(64), content: 'approved draft artifact' }, correlationId: 'corr-1' });
  assert.equal(result.accepted, true);
  assert.equal(result.receiptId, 'relay-1');
  assert.equal(submitted.request.artifactHash, 'a'.repeat(64));
  assert.equal(submitted.options.artifact.content, 'approved draft artifact');
  assert.equal(submitted.options.idempotencyKey, 'corr-1');
  assert.equal('content' in submitted.request, false);
});

test('Relay gate fails closed on unavailable intake and invalid receipt', async () => {
  const unavailable = createSchedulerRelayGate({ intake: async () => { throw new Error('offline'); }, verifyReceipt: async () => ({ valid: true }) });
  await assert.rejects(() => unavailable({ ...base, artifact: { sha256: 'b'.repeat(64), contentRef: 'relay-upload://artifact-1' } }), /offline/);
  const invalid = createSchedulerRelayGate({ intake: async () => ({}), verifyReceipt: async () => ({ valid: false }) });
  await assert.rejects(() => invalid({ ...base, artifact: { sha256: 'b'.repeat(64), contentRef: 'relay-upload://artifact-1' } }), /relay_receipt_missing_or_invalid/);
});

test('Redis audit sink appends allowlisted metadata atomically and supports lookup', async () => {
  const calls = [];
  const sink = createRedisAuditSink({
    url: 'https://redis.example', token: 'test-token',
    fetchImpl: async (url, options) => {
      calls.push({ url, options });
      return { ok: true, json: async () => ({ result: 1 }) };
    },
    now: () => new Date('2026-12-03T15:00:00.000Z'),
  });
  const event = await sink.append({ event: 'lane.completed', laneId: 'social-posts', prompt: 'must not persist', token: 'secret', runKey: 'r-1' });
  assert.equal(event.laneId, 'social-posts');
  assert.equal('prompt' in event, false);
  assert.equal('token' in event, false);
  assert.equal(calls.length, 1);
  assert.match(decodeURIComponent(calls[0].url), /EVAL/);
  assert.match(decodeURIComponent(calls[0].url), /LTRIM/);
});

test('Redis audit sink refuses missing credentials and invalid retention', () => {
  assert.throws(() => createRedisAuditSink({ url: '', token: '' }), /credentials/);
  assert.throws(() => createRedisAuditSink({ url: 'https://redis.example', token: 'x', ttlSeconds: 10 }), /TTL/);
});

test('scheduler authorization rejects approval bound to a different parent or lane', async () => {
  const result = await authorizer({
    verifyApproval: async ({ subject, missionId, destination, approvalClass }) => ({
      valid: true, id: 'approval-wrong-lane', subject, missionId,
      parentId: 'neo-market-agent', laneId: 'market-data',
      destination, approvalClass, expiresAt: '2026-12-04T00:00:00Z',
    }),
  })(base);
  assert.equal(result.allowed, false);
  assert.equal(result.reasonCode, 'mission_approval_missing_or_stale');
});
