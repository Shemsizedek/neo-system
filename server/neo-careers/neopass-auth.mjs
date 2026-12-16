import { createHash } from 'node:crypto';

const ROLES = Object.freeze([
  'participant', 'employer', 'site-steward', 'evidence-verifier',
  'payroll-reviewer', 'partner-contact', 'partner-reviewer', 'participant-reviewer', 'administrator'
]);
const ROLE_SET = new Set(ROLES);
const POLICIES = Object.freeze({
  'participant.enroll.self': { roles: ['participant'], ownerOnly: true },
  'participant.read.self': { roles: ['participant'], ownerOnly: true },
  'participant.read.any': { roles: ['administrator'], ownerOnly: false },
  'participant.consent.verify': { roles: ['participant-reviewer', 'administrator'], ownerOnly: false },
  'housing-site.register': { roles: ['site-steward', 'administrator'], ownerOnly: false },
  'housing-site.read': { roles: ['site-steward', 'evidence-verifier', 'administrator'], ownerOnly: false },
  'housing-site.verify': { roles: ['evidence-verifier', 'administrator'], ownerOnly: false },
  'milestone.submit.self': { roles: ['participant'], ownerOnly: true },
  'milestone.submit.site': { roles: ['site-steward', 'administrator'], ownerOnly: false },
  'milestone.read.self': { roles: ['participant'], ownerOnly: true },
  'milestone.read.any': { roles: ['site-steward', 'evidence-verifier', 'administrator'], ownerOnly: false },
  'milestone.verify': { roles: ['evidence-verifier', 'administrator'], ownerOnly: false },
  'ledger.record': { roles: ['payroll-reviewer', 'administrator'], ownerOnly: false },
  'ledger.read.self': { roles: ['participant'], ownerOnly: true },
  'ledger.read.any': { roles: ['payroll-reviewer', 'administrator'], ownerOnly: false },
  'ledger.reconcile': { roles: ['payroll-reviewer', 'administrator'], ownerOnly: false },
  'partner.submit': { roles: ['partner-contact', 'administrator'], ownerOnly: false },
  'partner.read': { roles: ['partner-reviewer', 'administrator'], ownerOnly: false },
  'partner.verify': { roles: ['partner-reviewer', 'administrator'], ownerOnly: false },
  'audit.read': { roles: ['administrator'], ownerOnly: false }
});

const tokenDigest = token => createHash('sha256').update(token).digest('hex');
const isHttps = value => typeof value === 'string' && /^https:\/\//.test(value);

export function createNeoPassAuthenticator({
  issuer,
  audience,
  jwksUri,
  verifySignedToken,
  resolveRoles,
  now = () => Date.now()
} = {}) {
  const configured = isHttps(issuer) && typeof audience === 'string' && audience.trim().length > 0 &&
    isHttps(jwksUri) && typeof verifySignedToken === 'function' && typeof resolveRoles === 'function';
  const sessions = new WeakMap();

  async function authenticate(accessToken) {
    if (!configured) return Object.freeze({ ok: false, reason: 'neopass_verifier_not_configured' });
    if (typeof accessToken !== 'string' || accessToken.length < 20 || accessToken.length > 32768) {
      return Object.freeze({ ok: false, reason: 'invalid_access_token' });
    }

    let claims;
    try {
      // This must be an operator-controlled JOSE/JWKS adapter that verifies the signature.
      // It must reject unsigned tokens, disallowed algorithms, invalid key use and key/issuer mismatch.
      claims = await verifySignedToken(accessToken, {
        issuer, audience, jwksUri,
        algorithms: ['RS256', 'ES256'],
        clockToleranceSeconds: 60
      });
    } catch {
      return Object.freeze({ ok: false, reason: 'token_signature_verification_failed' });
    }

    if (!claims || typeof claims !== 'object' || Array.isArray(claims)) {
      return Object.freeze({ ok: false, reason: 'invalid_verified_claims' });
    }
    const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    const current = Math.floor(now() / 1000);
    if (claims.iss !== issuer) return Object.freeze({ ok: false, reason: 'issuer_mismatch' });
    if (!audiences.includes(audience)) return Object.freeze({ ok: false, reason: 'audience_mismatch' });
    if (audiences.length > 1 && claims.azp !== audience) return Object.freeze({ ok: false, reason: 'authorized_party_mismatch' });
    if (typeof claims.sub !== 'string' || !claims.sub.trim() || claims.sub.length > 255) {
      return Object.freeze({ ok: false, reason: 'invalid_subject' });
    }
    if (!Number.isSafeInteger(claims.exp) || claims.exp <= current) {
      return Object.freeze({ ok: false, reason: 'expired_or_missing_expiry' });
    }
    if (claims.nbf !== undefined && (!Number.isSafeInteger(claims.nbf) || claims.nbf > current + 60)) {
      return Object.freeze({ ok: false, reason: 'token_not_yet_valid' });
    }
    if (claims.iat !== undefined && (!Number.isSafeInteger(claims.iat) || claims.iat > current + 60)) {
      return Object.freeze({ ok: false, reason: 'invalid_issued_at' });
    }

    let assignedRoles;
    try {
      // Roles are resolved from the server-side authority, never copied from token claims.
      assignedRoles = await resolveRoles({ subject: claims.sub, issuer });
    } catch {
      return Object.freeze({ ok: false, reason: 'role_resolution_failed' });
    }
    if (!Array.isArray(assignedRoles) || assignedRoles.some(role => !ROLE_SET.has(role))) {
      return Object.freeze({ ok: false, reason: 'invalid_role_mapping' });
    }

    const roles = Object.freeze([...new Set(assignedRoles)]);
    const session = Object.freeze({
      subject: claims.sub, issuer, audience, expiresAt: claims.exp,
      roles, sessionId: tokenDigest(accessToken)
    });
    sessions.set(session, true);
    return Object.freeze({ ok: true, session });
  }

  function authorize({ session, action, resourceOwnerId } = {}) {
    if (!session || typeof session !== 'object' || !sessions.has(session)) {
      return Object.freeze({ allowed: false, reason: 'untrusted_session' });
    }
    if (session.expiresAt <= Math.floor(now() / 1000)) {
      return Object.freeze({ allowed: false, reason: 'expired_session' });
    }
    const policy = POLICIES[action];
    if (!policy) return Object.freeze({ allowed: false, reason: 'unsupported_action' });
    if (!policy.roles.some(role => session.roles.includes(role))) {
      return Object.freeze({ allowed: false, reason: 'insufficient_role' });
    }
    if (policy.ownerOnly && resourceOwnerId !== session.subject) {
      return Object.freeze({ allowed: false, reason: 'resource_owner_mismatch' });
    }
    return Object.freeze({ allowed: true, reason: 'authorized', subject: session.subject, action });
  }

  return Object.freeze({
    authenticate,
    authorize,
    capabilities() {
      return Object.freeze({
        provider: 'NEOPass',
        adapterConfigured: configured,
        signatureVerifierConfigured: typeof verifySignedToken === 'function',
        serverRoleResolverConfigured: typeof resolveRoles === 'function',
        liveNeopassConnectionVerified: false,
        sessionPersistence: false,
        signingEnabled: false,
        payrollEnabled: false
      });
    }
  });
}
