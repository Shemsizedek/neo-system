import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { issueNeopassToken, verifyNeopassToken } from '../neo-platform-api/neopass-google-auth.mjs';

export const NEO_SCHEDULER_CLIENT_ID = 'neo-scheduler';
export const NEO_SCHEDULER_SCOPE = 'scheduler:dispatch';
const CODE_TTL_MS = 120000;
const TOKEN_TTL_SECONDS = 900;
const digest = value => createHash('sha256').update(value).digest('base64url');
const json = (res, status, value) => {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff' });
  res.end(JSON.stringify(value));
};
async function readForm(req) {
  let raw = '';
  for await (const chunk of req) { raw += chunk; if (raw.length > 12000) throw new Error('request_too_large'); }
  return new URLSearchParams(raw);
}
function parseRequest(url, { clientId, redirectUri }) {
  const params = url.searchParams;
  for (const key of ['client_id', 'redirect_uri', 'response_type', 'scope', 'state', 'code_challenge', 'code_challenge_method', 'parent_ids', 'lane_ids']) {
    if (params.getAll(key).length !== 1) throw new Error('invalid_authorization_request');
  }
  if (params.get('client_id') !== clientId || params.get('redirect_uri') !== redirectUri
    || params.get('response_type') !== 'code' || params.get('scope') !== NEO_SCHEDULER_SCOPE
    || params.get('code_challenge_method') !== 'S256'
    || !/^[A-Za-z0-9_-]{43}$/.test(params.get('code_challenge'))
    || !/^[A-Za-z0-9_-]{32,128}$/.test(params.get('state'))) throw new Error('invalid_authorization_request');
  const parentIds = params.get('parent_ids').split(',').map(x => x.trim()).filter(Boolean);
  const laneIds = params.get('lane_ids').split(',').map(x => x.trim()).filter(Boolean);
  if (!parentIds.length || !laneIds.length || new Set(parentIds).size !== parentIds.length || new Set(laneIds).size !== laneIds.length) {
    throw new Error('invalid_authorization_targets');
  }
  return { clientId, redirectUri, state: params.get('state'), challenge: params.get('code_challenge'), parentIds, laneIds };
}

export function createFirestoreSchedulerCodeStore({ db }) {
  if (!db) throw new Error('scheduler_code_store_database_required');
  const collection = db.collection('neoSchedulerAuthorizationCodes');
  return Object.freeze({
    async issue(code, record) {
      await collection.doc(digest(code)).create({ ...record, expiresAt: new Date(record.expiresMs) });
    },
    async consume(code) {
      const ref = collection.doc(digest(code));
      return db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists) return null;
        const value = snap.data();
        tx.delete(ref);
        return value;
      });
    },
  });
}

export function createFirestoreSchedulerGrantStore({ db, now = () => new Date() }) {
  if (!db) throw new Error('scheduler_grant_store_database_required');
  const collection = db.collection('neoSchedulerServiceGrants');
  return Object.freeze({
    async issue(record) {
      const id = randomUUID();
      const value = { ...record, id, status: 'active', createdAt: now().toISOString(), revokedAt: null };
      await collection.doc(id).create(value);
      return value;
    },
    async get(id) {
      const snap = await collection.doc(String(id)).get();
      return snap.exists ? { id: snap.id, ...snap.data() } : null;
    },
    async list(subject) {
      const snapshot = await collection.where('subject', '==', subject).get();
      return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    },
    async findActive({ subject, audience, scope, parentId, laneId }) {
      const records = await this.list(subject);
      const nowMs = Date.parse(now().toISOString());
      return records.find(record => record.status === 'active' && !record.revokedAt
        && record.audience === audience && record.scope === scope
        && Date.parse(record.expiresAt) > nowMs
        && record.parentIds?.includes(parentId) && record.laneIds?.includes(laneId)) || null;
    },
    async revoke({ id, subject }) {
      const ref = collection.doc(String(id));
      return db.runTransaction(async tx => {
        const snap = await tx.get(ref);
        if (!snap.exists || snap.data().subject !== subject) return false;
        if (snap.data().status === 'revoked') return true;
        tx.update(ref, { status: 'revoked', revokedAt: now().toISOString() });
        return true;
      });
    },
  });
}

export function createSchedulerNeopassAuthorizationBridge({
  codeStore,
  grantStore,
  authService,
  subjectResolver,
  verifyPasskeyStepUp,
  validateTargets,
  jwtSecret,
  jwtIssuer = 'neo-pass',
  clientId = NEO_SCHEDULER_CLIENT_ID,
  redirectUri,
  now = () => Date.now(),
} = {}) {
  if (!codeStore || !grantStore || !authService || typeof subjectResolver !== 'function'
    || typeof verifyPasskeyStepUp !== 'function' || typeof validateTargets !== 'function'
    || !jwtSecret || !redirectUri) throw new Error('scheduler_neopass_bridge_configuration_required');
  const callback = new URL(redirectUri);
  if (callback.protocol !== 'https:' || callback.hash || callback.username || callback.password) throw new Error('scheduler_redirect_uri_must_be_https');
  const clock = () => { const value = now(); return typeof value === 'number' ? value : Date.parse(value); };
  return async (req, res, url = new URL(req.url || '/', 'https://neo.invalid')) => {
    if (!url.pathname.startsWith('/oauth/scheduler/')) return false;
    try {
      if (url.pathname === '/oauth/scheduler/authorize' && ['GET', 'POST'].includes(req.method)) {
        const requested = parseRequest(url, { clientId, redirectUri });
        const subject = subjectResolver(req);
        const claims = req.neopassClaims || {};
        if (!subject || claims.sub !== subject) return json(res, 401, { error: 'neopass_identity_required' }), true;
        const member = await authService.session(subject, claims);
        if ((member?.neopassStatus !== 'active' && member?.role !== 'executive-admin') || (member?.subject && member.subject !== subject)) return json(res, 403, { error: 'active_neopass_membership_required' }), true;
        if (await verifyPasskeyStepUp({ subject, claims, request: req }) !== true) return json(res, 403, { error: 'fresh_passkey_step_up_required' }), true;
        if (await validateTargets({ subject, parentIds: requested.parentIds, laneIds: requested.laneIds }) !== true) {
          return json(res, 400, { error: 'scheduler_targets_not_registered' }), true;
        }
        if (req.method === 'GET') {
          const html = `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Authorize NEO Scheduler</title><body><main><h1>Authorize NEO Scheduler</h1><p>Verified NEO Pass member: ${String(member.displayName || 'Member').replace(/[&<>"]/g, '')}</p><p>Permission: scheduler dispatch only.</p><p>Parent agents: ${requested.parentIds.join(', ')}</p><p>Sub-lanes: ${requested.laneIds.join(', ')}</p><form method="post" action="${url.pathname + url.search}"><input type="hidden" name="consent" value="allow"><button type="submit">Approve scheduler access</button></form></main></body></html>`;
          res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'; base-uri 'none'", 'referrer-policy': 'no-referrer' });
          res.end(html); return true;
        }
        if (req.headers.origin !== callback.origin || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'cross_site_request_blocked' }), true;
        const form = await readForm(req);
        if (form.getAll('consent').length !== 1 || form.get('consent') !== 'allow') return json(res, 400, { error: 'consent_required' }), true;
        const grant = await grantStore.issue({
          subject, clientId, audience: clientId, scope: NEO_SCHEDULER_SCOPE,
          parentIds: requested.parentIds, laneIds: requested.laneIds,
          expiresAt: new Date(clock() + 30 * 24 * 60 * 60 * 1000).toISOString(),
        });
        const code = randomBytes(32).toString('base64url');
        try {
          await codeStore.issue(code, {
            subject, grantId: grant.id, clientId, redirectUri,
            challenge: requested.challenge, state: requested.state,
            expiresMs: clock() + CODE_TTL_MS,
          });
        } catch (error) {
          await grantStore.revoke({ id: grant.id, subject });
          throw error;
        }
        const target = new URL(redirectUri);
        target.searchParams.set('code', code);
        target.searchParams.set('state', requested.state);
        res.writeHead(303, { location: target.href, 'cache-control': 'no-store', 'referrer-policy': 'no-referrer' });
        res.end(); return true;
      }
      if (url.pathname === '/oauth/scheduler/token' && req.method === 'POST') {
        const form = await readForm(req);
        for (const key of ['code', 'code_verifier', 'client_id', 'redirect_uri']) if (form.getAll(key).length !== 1) return json(res, 400, { error: 'invalid_grant' }), true;
        if (form.get('client_id') !== clientId || form.get('redirect_uri') !== redirectUri
          || !/^[A-Za-z0-9_-]{43}$/.test(form.get('code') || '')
          || !/^[A-Za-z0-9_-]{43,128}$/.test(form.get('code_verifier') || '')) return json(res, 400, { error: 'invalid_grant' }), true;
        const record = await codeStore.consume(form.get('code'));
        const actual = Buffer.from(digest(form.get('code_verifier')));
        const expected = Buffer.from(record?.challenge || '');
        if (!record || record.expiresMs <= clock() || record.clientId !== clientId || record.redirectUri !== redirectUri
          || actual.length !== expected.length || !timingSafeEqual(actual, expected)) return json(res, 400, { error: 'invalid_grant' }), true;
        const grant = await grantStore.get(record.grantId);
        if (!grant || grant.subject !== record.subject || grant.status !== 'active' || grant.revokedAt
          || grant.expiresAt <= new Date(clock()).toISOString()) return json(res, 400, { error: 'invalid_grant' }), true;
        const token = issueNeopassToken({
          subject: grant.subject, secret: jwtSecret, issuer: jwtIssuer, now: clock, ttlSeconds: TOKEN_TTL_SECONDS,
          claims: { token_use: 'scheduler-service', aud: clientId, scope: NEO_SCHEDULER_SCOPE, grant_id: grant.id, parent_ids: grant.parentIds, lane_ids: grant.laneIds },
        });
        return json(res, 200, { access_token: token, token_type: 'Bearer', expires_in: TOKEN_TTL_SECONDS, scope: NEO_SCHEDULER_SCOPE }), true;
      }
      if (url.pathname === '/oauth/scheduler/grants' && req.method === 'GET') {
        const subject = subjectResolver(req);
        if (!subject) return json(res, 401, { error: 'neopass_identity_required' }), true;
        const grants = await grantStore.list(subject);
        return json(res, 200, { grants: grants.map(({ id, audience, scope, parentIds, laneIds, status, createdAt, expiresAt, revokedAt }) => ({ id, audience, scope, parentIds, laneIds, status, createdAt, expiresAt, revokedAt })) }), true;
      }
      if (url.pathname === '/oauth/scheduler/revoke' && req.method === 'POST') {
        if (req.headers.origin !== callback.origin || req.headers['sec-fetch-site'] === 'cross-site') return json(res, 403, { error: 'cross_site_request_blocked' }), true;
        const subject = subjectResolver(req);
        if (!subject) return json(res, 401, { error: 'neopass_identity_required' }), true;
        const form = await readForm(req);
        if (form.getAll('grant_id').length !== 1 || !form.get('grant_id')) return json(res, 400, { error: 'grant_id_required' }), true;
        const revoked = await grantStore.revoke({ id: form.get('grant_id'), subject });
        return json(res, revoked ? 200 : 404, { revoked }), true;
      }
      return json(res, 405, { error: 'method_not_allowed' }), true;
    } catch (error) {
      json(res, error.status || 400, { error: error.code || error.message || 'scheduler_authorization_failed' });
      return true;
    }
  };
}

export async function verifySchedulerServiceToken(token, {
  secret, issuer = 'neo-pass', clientId = NEO_SCHEDULER_CLIENT_ID,
  grantStore, now = () => Date.now(),
} = {}) {
  if (!grantStore) return null;
  const claims = verifyNeopassToken(token, { secret, issuer, now });
  const current = now();
  const currentMs = typeof current === 'number' ? current : Date.parse(current);
  if (!claims || claims.token_use !== 'scheduler-service' || claims.aud !== clientId
    || claims.scope !== NEO_SCHEDULER_SCOPE || !claims.grant_id
    || !Array.isArray(claims.parent_ids) || !Array.isArray(claims.lane_ids)) return null;
  const grant = await grantStore.get(claims.grant_id);
  if (!grant || grant.subject !== claims.sub || grant.status !== 'active' || grant.revokedAt
    || grant.audience !== clientId || grant.scope !== NEO_SCHEDULER_SCOPE
    || grant.expiresAt <= new Date(currentMs).toISOString()
    || JSON.stringify(grant.parentIds) !== JSON.stringify(claims.parent_ids)
    || JSON.stringify(grant.laneIds) !== JSON.stringify(claims.lane_ids)) return null;
  return { subject: claims.sub, issuer: claims.iss, audience: clientId, scope: NEO_SCHEDULER_SCOPE, grantId: grant.id, parentIds: grant.parentIds, laneIds: grant.laneIds, claims };
}
