import { randomUUID } from 'node:crypto';

const DEFAULT_TTL_SECONDS = 60 * 60 * 24 * 90;
const SAFE_EVENT_FIELDS = new Set([
  'event', 'correlationId', 'runKey', 'laneId', 'parentId', 'missionId',
  'subjectId', 'destination', 'approvalClass', 'outcome', 'reasonCode',
  'occurredAt', 'artifactHash', 'relayReceiptId',
]);

function safeAuditEvent(input, now) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) throw new Error('invalid_audit_event');
  const event = {};
  for (const [key, value] of Object.entries(input)) {
    if (!SAFE_EVENT_FIELDS.has(key)) continue;
    if (typeof value === 'string' && value.length <= 512) event[key] = value;
    else if (typeof value === 'number' && Number.isFinite(value)) event[key] = value;
  }
  if (typeof event.event !== 'string' || !event.event) throw new Error('audit_event_type_required');
  event.correlationId ||= randomUUID();
  event.occurredAt ||= now().toISOString();
  return Object.freeze(event);
}

export function createRedisAuditSink({
  url = process.env.UPSTASH_REDIS_REST_URL,
  token = process.env.UPSTASH_REDIS_REST_TOKEN,
  key = 'neo:parent-agent-scheduler:audit:v1',
  ttlSeconds = DEFAULT_TTL_SECONDS,
  maxEntries = 100000,
  fetchImpl = fetch,
  now = () => new Date(),
} = {}) {
  if (!url || !token) throw new Error('durable scheduler audit requires Upstash Redis REST credentials');
  if (!Number.isInteger(ttlSeconds) || ttlSeconds < 86400 || ttlSeconds > 31536000) throw new Error('audit TTL must be between one day and one year');
  if (!Number.isInteger(maxEntries) || maxEntries < 100 || maxEntries > 1000000) throw new Error('audit maxEntries is outside the permitted range');
  const endpoint = url.replace(/\/$/, '');
  async function command(parts) {
    const response = await fetchImpl(`${endpoint}/${parts.map(encodeURIComponent).join('/')}`, {
      method: 'GET', headers: { Authorization: `Bearer ${token}` },
    });
    if (!response.ok) throw new Error(`scheduler audit storage unavailable: HTTP ${response.status}`);
    const payload = await response.json().catch(() => null);
    if (!payload || payload.error) throw new Error('scheduler audit storage rejected the request');
    return payload.result;
  }
  return Object.freeze({
    durable: true,
    async append(input) {
      const event = safeAuditEvent(input, now);
      const script = "redis.call('RPUSH', KEYS[1], ARGV[1]); redis.call('LTRIM', KEYS[1], -tonumber(ARGV[2]), -1); redis.call('EXPIRE', KEYS[1], tonumber(ARGV[3])); return #redis.call('LRANGE', KEYS[1], 0, -1)";
      await command(['EVAL', script, 1, key, JSON.stringify(event), maxEntries, ttlSeconds]);
      return event;
    },
    async find({ correlationId, runKey, laneId } = {}) {
      if (![correlationId, runKey, laneId].some(value => typeof value === 'string' && value)) throw new Error('audit_lookup_filter_required');
      const rows = await command(['LRANGE', key, 0, -1]);
      if (!Array.isArray(rows)) throw new Error('scheduler audit response is invalid');
      return rows.map(value => {
        try { return JSON.parse(value); } catch { throw new Error('scheduler audit record is corrupt'); }
      }).filter(event => (!correlationId || event.correlationId === correlationId)
        && (!runKey || event.runKey === runKey) && (!laneId || event.laneId === laneId));
    },
  });
}

export function createSchedulerAuthorizer({
  resolveTrustedIdentity,
  loadGrant,
  verifyApproval,
  issuer,
  audience = 'neo-scheduler',
  scope = 'scheduler:dispatch',
  now = () => new Date(),
} = {}) {
  if (typeof resolveTrustedIdentity !== 'function' || typeof loadGrant !== 'function'
    || typeof verifyApproval !== 'function' || typeof issuer !== 'string' || !issuer) {
    throw new Error('scheduler authorization dependencies are required');
  }
  return async ({ request, lane, parent, mission, destination, approval }) => {
    if (!request || !lane || !parent || !mission || typeof mission.id !== 'string' || !mission.id
      || typeof destination !== 'string' || !destination || !Array.isArray(lane.destinations)
      || !lane.destinations.includes(destination)) return { allowed: false, reasonCode: 'mission_or_destination_invalid' };
    const identity = await resolveTrustedIdentity(request);
    const claims = identity?.claims;
    const subject = typeof identity?.subject === 'string' ? identity.subject : claims?.sub;
    const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
    const scopes = typeof claims?.scope === 'string' ? claims.scope.split(/\s+/) : Array.isArray(claims?.scope) ? claims.scope : [];
    const current = now();
    const currentMs = current instanceof Date ? current.getTime() : Date.parse(current);
    if (!subject || claims?.sub !== subject || claims?.iss !== issuer || !audiences.includes(audience)
      || !scopes.includes(scope) || !Number.isFinite(Number(claims?.exp)) || Number(claims.exp) * 1000 <= currentMs) {
      return { allowed: false, reasonCode: 'trusted_service_identity_invalid' };
    }
    const grant = await loadGrant({ subject, audience, scope, parentId: parent.id, laneId: lane.id });
    if (!grant || grant.subject !== subject || grant.audience !== audience || grant.scope !== scope
      || grant.status !== 'active' || grant.revokedAt || !Number.isFinite(Date.parse(grant.expiresAt))
      || Date.parse(grant.expiresAt) <= currentMs || !Array.isArray(grant.parentIds) || !grant.parentIds.includes(parent.id)
      || !Array.isArray(grant.laneIds) || !grant.laneIds.includes(lane.id)) {
      return { allowed: false, reasonCode: 'scheduler_service_grant_missing_or_revoked' };
    }
    const approved = await verifyApproval({
      approval, subject, missionId: mission.id, parentId: parent.id, laneId: lane.id,
      destination, approvalClass: lane.approvalClass, now: new Date(currentMs),
    });
    if (!approved?.valid || approved.subject !== subject || approved.missionId !== mission.id
      || approved.parentId !== parent.id || approved.laneId !== lane.id
      || approved.destination !== destination || approved.approvalClass !== lane.approvalClass
      || !Number.isFinite(Date.parse(approved.expiresAt)) || Date.parse(approved.expiresAt) <= currentMs) {
      return { allowed: false, reasonCode: 'mission_approval_missing_or_stale' };
    }
    return Object.freeze({
      allowed: true, subject, audience, scope, missionId: mission.id,
      destination, approvalClass: lane.approvalClass, grantId: grant.id,
      approvalId: approved.id,
    });
  };
}

export function createSchedulerRelayGate({ intake, verifyReceipt } = {}) {
  if (typeof intake !== 'function' || typeof verifyReceipt !== 'function') {
    throw new Error('scheduler Relay intake and receipt verifier are required');
  }
  return async ({ artifact, parent, lane, mission, destination, correlationId }) => {
    if (!artifact || typeof artifact.sha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(artifact.sha256)
      || !(typeof artifact.content === 'string' || typeof artifact.contentRef === 'string')
      || !parent?.id || !lane?.id || !mission?.id || !destination
      || !Array.isArray(lane.destinations) || !lane.destinations.includes(destination)) {
      throw new Error('relay_intake_metadata_invalid');
    }
    const request = Object.freeze({
      correlationId: correlationId || randomUUID(),
      artifactHash: artifact.sha256.toLowerCase(),
      parentId: parent.id,
      laneId: lane.id,
      missionId: mission.id,
      destination,
      approvalClass: lane.approvalClass,
    });
    // Artifact bytes or a Relay-resolvable content reference travel only to the Relay intake adapter, never to audit records.
    const receipt = await intake(request, { idempotencyKey: request.correlationId, artifact });
    const verified = await verifyReceipt(receipt, request);
    if (!verified?.valid || verified.artifactHash !== request.artifactHash
      || verified.missionId !== request.missionId || verified.destination !== request.destination
      || verified.parentId !== request.parentId || verified.laneId !== request.laneId
      || verified.approvalClass !== request.approvalClass || verified.correlationId !== request.correlationId
      || typeof verified.receiptId !== 'string' || !verified.receiptId) {
      throw new Error('relay_receipt_missing_or_invalid');
    }
    return Object.freeze({
      accepted: true,
      receiptId: verified.receiptId,
      artifactHash: request.artifactHash,
      missionId: request.missionId,
      destination: request.destination,
      correlationId: request.correlationId,
    });
  };
}
