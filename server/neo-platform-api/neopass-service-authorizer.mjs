import { createHash } from 'node:crypto';
import { authorizeService, servicePolicies } from './neopass-service-registry.mjs';

// Staging-only adapter. No route or enrollment operation is registered.
export function serviceGrantKey({subject, tenant, service, scope}) {
  return createHash('sha256').update(JSON.stringify([tenant,subject,service,scope])).digest('hex');
}
export function createFirestoreServiceGrantReader({db}) {
  if (typeof db?.collection !== 'function') throw Error('grant_store_required');
  return async key => {
    const snapshot = await db.collection('neopassServiceGrants').doc(serviceGrantKey(key)).get();
    return snapshot.exists ? snapshot.data() : null;
  };
}

// resolveSubject must be the trusted NEOpass cryptographic resolver configured
// with the canonical issuer. tenant/service/scope must be route-owned constants.
// A session is not a service grant; do not trust user body or role claims.
export function createServiceAuthorizer({resolveSubject, registry, readGrant, now=Date.now}={}) {
  if (typeof resolveSubject !== 'function' || typeof registry?.getNEOpassCredential !== 'function' ||
      typeof readGrant !== 'function' || typeof now !== 'function') throw Error('service_authorizer_configuration_required');
  return async (req, {tenant,service,scope}={}) => {
    try {
      if (!Object.hasOwn(servicePolicies,service) || !servicePolicies[service].includes(scope) ||
          typeof tenant !== 'string' || !tenant) return false;
      // Discard caller-supplied claims, subject and grant.
      const verifiedRequest = {headers:req.headers};
      const subject = await resolveSubject(verifiedRequest);
      const claims = verifiedRequest.neopassClaims;
      if (typeof subject !== 'string' || !subject || claims?.sub !== subject ||
          Object.hasOwn(claims,'token_use') || !Number.isFinite(claims.exp) ||
          !Number.isFinite(now()) || claims.exp <= now()/1000) return false;
      const record = await registry.getNEOpassCredential(subject);
      // No executive fallback or inferred tenant membership.
      if (!record || record.subject !== subject || record.status !== 'active' || record.tenant !== tenant) return false;
      const grant = await readGrant({subject,tenant,service,scope});
      const checkedAt = now();
      if (!Number.isFinite(checkedAt) || claims.exp <= checkedAt/1000) return false;
      return authorizeService({principal:{subject,tenant:record.tenant,verified:true,active:true},
        grant,tenant,service,scope,now:checkedAt});
    } catch { return false; }
  };
}
