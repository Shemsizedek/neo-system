import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSchedulerNeopassAuthorizationBridge, verifySchedulerServiceToken } from './scheduler-neopass-bridge.mjs';

const secret = 'test-only-scheduler-secret';
const redirectUri = 'https://neo.holytemples.org/api/scheduler/callback';
const verifier = 'v'.repeat(43);
const challenge = createHash('sha256').update(verifier).digest('base64url');
const state = 's'.repeat(43);
const params = new URLSearchParams({
  client_id: 'neo-scheduler', redirect_uri: redirectUri, response_type: 'code',
  scope: 'scheduler:dispatch', state, code_challenge: challenge, code_challenge_method: 'S256',
  parent_ids: 'neo-social-media-agent', lane_ids: 'social-bulletin',
});
function fixture(overrides = {}) {
  const codes = new Map();
  const grants = new Map();
  let clock = Date.parse('2026-12-03T15:00:00.000Z');
  const codeStore = {
    async issue(code, value) { codes.set(code, structuredClone(value)); },
    async consume(code) { const value = codes.get(code); codes.delete(code); return value || null; },
  };
  const grantStore = {
    async issue(value) { const grant = { ...value, id: 'grant-1', status: 'active', revokedAt: null }; grants.set(grant.id, grant); return grant; },
    async get(id) { return grants.get(id) || null; },
    async list(subject) { return [...grants.values()].filter(x => x.subject === subject); },
    async revoke({ id, subject }) { const grant = grants.get(id); if (!grant || grant.subject !== subject) return false; grant.status = 'revoked'; grant.revokedAt = new Date(clock).toISOString(); return true; },
  };
  const bridge = createSchedulerNeopassAuthorizationBridge({
    codeStore, grantStore,
    authService: { async session() { return { neopassStatus: 'active', displayName: 'Test Member' }; } },
    subjectResolver: req => { req.neopassClaims = { sub: 'neo:subject-1', iss: 'neo-pass' }; return 'neo:subject-1'; },
    verifyPasskeyStepUp: async () => true,
    validateTargets: async ({ parentIds, laneIds }) => parentIds[0] === 'neo-social-media-agent' && laneIds[0] === 'social-bulletin',
    jwtSecret: secret, redirectUri, now: () => clock,
    ...overrides,
  });
  return { bridge, grantStore, advance: ms => { clock += ms; }, codes, grants };
}
async function call(handler, { path, method = 'GET', body = '', headers = {} }) {
  const req = { url: path, method, headers, async *[Symbol.asyncIterator]() { yield body; } };
  const res = { status: null, headers: {}, payload: '', writeHead(status, values = {}) { this.status = status; Object.assign(this.headers, values); }, end(value = '') { this.payload = value; } };
  await handler(req, res, new URL(path, 'https://neo.holytemples.org'));
  return res;
}
async function authorize(handler, headers = { origin: 'https://neo.holytemples.org' }) {
  const result = await call(handler, { path: '/oauth/scheduler/authorize?' + params, method: 'POST', headers, body: 'consent=allow' });
  assert.equal(result.status, 303);
  return new URL(result.headers.location).searchParams.get('code');
}
async function exchange(handler, code, proof = verifier) {
  return call(handler, { path: '/oauth/scheduler/token', method: 'POST', body: new URLSearchParams({
    client_id: 'neo-scheduler', redirect_uri: redirectUri, code, code_verifier: proof,
  }).toString() });
}

test('scheduler service grant requires NEO Pass identity, active membership, and passkey step-up', async () => {
  const noPasskey = fixture({ verifyPasskeyStepUp: async () => false });
  const result = await call(noPasskey.bridge, { path: '/oauth/scheduler/authorize?' + params, method: 'POST', headers: { origin: 'https://neo.holytemples.org' }, body: 'consent=allow' });
  assert.equal(result.status, 403);
  assert.equal(JSON.parse(result.payload).error, 'fresh_passkey_step_up_required');
});

test('PKCE consent issues narrowly scoped, target-bound service token', async () => {
  const { bridge, grantStore } = fixture();
  const code = await authorize(bridge);
  const response = await exchange(bridge, code);
  assert.equal(response.status, 200);
  const token = JSON.parse(response.payload).access_token;
  const verified = await verifySchedulerServiceToken(token, { secret, grantStore, now: () => Date.parse('2026-12-03T15:00:00.000Z') });
  assert.equal(verified.subject, 'neo:subject-1');
  assert.equal(verified.scope, 'scheduler:dispatch');
  assert.deepEqual(verified.parentIds, ['neo-social-media-agent']);
  assert.deepEqual(verified.laneIds, ['social-bulletin']);
});

test('PKCE codes are single-use and reject wrong verifier', async () => {
  const { bridge } = fixture();
  const code = await authorize(bridge);
  assert.equal((await exchange(bridge, code, 'x'.repeat(43))).status, 400);
  assert.equal((await exchange(bridge, code)).status, 400);
});

test('authorization rejects cross-site consent and unregistered targets', async () => {
  const { bridge } = fixture();
  const crossSite = await call(bridge, { path: '/oauth/scheduler/authorize?' + params, method: 'POST', headers: { origin: 'https://attacker.example', 'sec-fetch-site': 'cross-site' }, body: 'consent=allow' });
  assert.equal(crossSite.status, 403);
  const bad = new URLSearchParams(params); bad.set('lane_ids', 'unregistered');
  const invalid = await call(bridge, { path: '/oauth/scheduler/authorize?' + bad, method: 'POST', headers: { origin: 'https://neo.holytemples.org' }, body: 'consent=allow' });
  assert.equal(invalid.status, 400);
});

test('revoked grants invalidate previously issued scheduler tokens', async () => {
  const { bridge, grantStore } = fixture();
  const code = await authorize(bridge);
  const token = JSON.parse((await exchange(bridge, code)).payload).access_token;
  const grant = [...(await grantStore.list('neo:subject-1'))][0];
  const revoke = await call(bridge, { path: '/oauth/scheduler/revoke', method: 'POST', headers: { origin: 'https://neo.holytemples.org' }, body: 'grant_id=' + grant.id });
  assert.equal(revoke.status, 200);
  assert.equal(await verifySchedulerServiceToken(token, { secret, grantStore }), null);
});

test('scheduler service token verifier rejects wrong audience and issuer', async () => {
  const { bridge, grantStore } = fixture();
  const code = await authorize(bridge);
  const token = JSON.parse((await exchange(bridge, code)).payload).access_token;
  assert.equal(await verifySchedulerServiceToken(token, { secret, issuer: 'wrong-issuer', grantStore }), null);
  assert.equal(await verifySchedulerServiceToken(token, { secret, clientId: 'other-service', grantStore }), null);
});
