import test from 'node:test';
import assert from 'node:assert/strict';
import { createNeoPassAuthenticator } from './neopass-auth.mjs';

const issuer = 'https://identity.example.org';
const audience = 'neo-careers';
const jwksUri = 'https://identity.example.org/.well-known/jwks.json';
const validClaims = { iss: issuer, aud: audience, sub: 'subject-neo-001', iat: 900, exp: 2000, roles: ['administrator'] };

function configured(overrides = {}) {
  return createNeoPassAuthenticator({
    issuer, audience, jwksUri,
    verifySignedToken: async () => ({ ...validClaims }),
    resolveRoles: async () => ['participant'],
    now: () => 1000 * 1000,
    ...overrides
  });
}

test('unconfigured NEOPass adapter fails closed', async () => {
  const auth = createNeoPassAuthenticator();
  assert.deepEqual(await auth.authenticate('a'.repeat(40)), { ok: false, reason: 'neopass_verifier_not_configured' });
  assert.equal(auth.capabilities().liveNeopassConnectionVerified, false);
});

test('signed-token adapter and server role resolver produce an opaque session', async () => {
  const auth = configured();
  const result = await auth.authenticate('a'.repeat(40));
  assert.equal(result.ok, true);
  assert.equal(result.session.subject, 'subject-neo-001');
  assert.deepEqual(result.session.roles, ['participant']);
  assert.equal(auth.authorize({ session: result.session, action: 'participant.read.self', resourceOwnerId: 'subject-neo-001' }).allowed, true);
  assert.equal(auth.authorize({ session: result.session, action: 'participant.enroll.self', resourceOwnerId: 'subject-neo-001' }).allowed, true);
});

test('token claims cannot self-assign privileged roles', async () => {
  const auth = configured({ verifySignedToken: async () => ({ ...validClaims, roles: ['administrator'] }) });
  const result = await auth.authenticate('a'.repeat(40));
  assert.equal(result.ok, true);
  assert.deepEqual(result.session.roles, ['participant']);
  assert.equal(auth.authorize({ session: result.session, action: 'partner.verify' }).allowed, false);
});

test('issuer and audience mismatches are rejected', async () => {
  const wrongIssuer = configured({ verifySignedToken: async () => ({ ...validClaims, iss: 'https://evil.example' }) });
  const wrongAudience = configured({ verifySignedToken: async () => ({ ...validClaims, aud: 'other-app' }) });
  assert.equal((await wrongIssuer.authenticate('a'.repeat(40))).reason, 'issuer_mismatch');
  assert.equal((await wrongAudience.authenticate('a'.repeat(40))).reason, 'audience_mismatch');
});

test('expired and not-yet-valid tokens are rejected', async () => {
  const expired = configured({ verifySignedToken: async () => ({ ...validClaims, exp: 999 }) });
  const notYetValid = configured({ verifySignedToken: async () => ({ ...validClaims, nbf: 1100 }) });
  assert.equal((await expired.authenticate('a'.repeat(40))).reason, 'expired_or_missing_expiry');
  assert.equal((await notYetValid.authenticate('a'.repeat(40))).reason, 'token_not_yet_valid');
});

test('signature failure and invalid role mappings fail closed', async () => {
  const failedSignature = configured({ verifySignedToken: async () => { throw new Error('bad signature'); } });
  const badRoles = configured({ resolveRoles: async () => ['superuser'] });
  assert.equal((await failedSignature.authenticate('a'.repeat(40))).reason, 'token_signature_verification_failed');
  assert.equal((await badRoles.authenticate('a'.repeat(40))).reason, 'invalid_role_mapping');
});

test('caller-created session objects cannot authorize', () => {
  const auth = configured();
  assert.equal(auth.authorize({ session: { subject: 'subject-neo-001', roles: ['administrator'], expiresAt: 2000 }, action: 'partner.verify' }).reason, 'untrusted_session');
});

test('participant access is owner-scoped and expired sessions are denied', async () => {
  let clock = 1000 * 1000;
  const auth = createNeoPassAuthenticator({
    issuer, audience, jwksUri,
    verifySignedToken: async () => ({ ...validClaims }),
    resolveRoles: async () => ['participant'],
    now: () => clock
  });
  const result = await auth.authenticate('b'.repeat(40));
  assert.equal(auth.authorize({ session: result.session, action: 'participant.read.self', resourceOwnerId: 'someone-else' }).reason, 'resource_owner_mismatch');
  clock = 3000 * 1000;
  assert.equal(auth.authorize({ session: result.session, action: 'participant.read.self', resourceOwnerId: 'subject-neo-001' }).reason, 'expired_session');
});

test('site stewards and reviewers receive distinct permissions', async () => {
  const steward = configured({ resolveRoles: async () => ['site-steward'] });
  const verifier = configured({ resolveRoles: async () => ['evidence-verifier'] });
  const a = await steward.authenticate('c'.repeat(40));
  const b = await verifier.authenticate('d'.repeat(40));
  assert.equal(steward.authorize({ session: a.session, action: 'housing-site.register' }).allowed, true);
  assert.equal(steward.authorize({ session: a.session, action: 'housing-site.verify' }).allowed, false);
  assert.equal(verifier.authorize({ session: b.session, action: 'housing-site.verify' }).allowed, true);
  assert.equal(verifier.authorize({ session: b.session, action: 'ledger.record' }).allowed, false);
});
