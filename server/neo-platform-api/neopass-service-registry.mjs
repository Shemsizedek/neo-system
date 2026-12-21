// Staging policy evaluator. Inputs must originate from trusted server-side
// identity verification and authoritative grant storage, never request bodies.
export const servicePolicies = Object.freeze({
  'neo-relay': Object.freeze(['relay:receipt:read']),
  'neo-sapien': Object.freeze(['sapien:assignment:read']),
  'neo-server': Object.freeze(['server:health:read'])
});
const valid = v => typeof v === 'string' && v.length > 0;
export function authorizeService({principal, grant, service, scope, tenant, now = Date.now()} = {}) {
  if (!Object.hasOwn(servicePolicies, service) || !servicePolicies[service].includes(scope)) return false;
  if (!principal || !grant || !Number.isFinite(now)) return false;
  if (![principal.subject, tenant, grant.subject, grant.tenant].every(valid)) return false;
  return principal.verified === true && principal.active === true &&
    principal.tenant === tenant && grant.tenant === tenant &&
    grant.subject === principal.subject && grant.service === service &&
    grant.scope === scope && grant.status === 'active' &&
    Number.isFinite(grant.notBeforeMs) && Number.isFinite(grant.expiresMs) &&
    grant.notBeforeMs <= now && now < grant.expiresMs;
}
