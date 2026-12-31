import test from 'node:test';
import assert from 'node:assert/strict';
import { createServiceAuthorizer, createFirestoreServiceGrantReader, serviceGrantKey } from './neopass-service-authorizer.mjs';
const route = {tenant:'fixture-tenant',service:'neo-relay',scope:'relay:receipt:read'};
const subject = 'fixture-subject';
const initialGrant = {subject,...route,status:'active',notBeforeMs:100,expiresMs:500};
const fixture = () => {
  const f = {time:200,claims:{sub:subject,exp:1},record:{subject,tenant:route.tenant,status:'active'},grant:{...initialGrant}};
  f.authorize = createServiceAuthorizer({
    resolveSubject:r=>{r.neopassClaims=f.claims;return f.subject===undefined?subject:f.subject;},
    registry:{getNEOpassCredential:async()=>{if(f.registryError)throw Error('unavailable');return f.record;}},
    readGrant:async k=>{assert.deepEqual(k,{subject,...route});if(f.grantError)throw Error('unavailable');return f.grant;},
    now:()=>f.time});
  return f;
};
const run=f=>f.authorize({headers:{},neopassClaims:{role:'admin'},grant:initialGrant},route);
test('verified session and explicit matching registry grant',async()=>assert.equal(await run(fixture()),true));
for (const [name,change] of [
  ['absent session',f=>f.subject=null],['absent claims',f=>f.claims=null],
  ['subject mismatch',f=>f.claims.sub='other'],['wrong token use',f=>f.claims.token_use='browser'],
  ['missing expiry',f=>delete f.claims.exp],['expired session',f=>f.claims.exp=0.2],
  ['missing identity record',f=>f.record=null],['inactive identity',f=>f.record.status='pending'],
  ['missing tenant',f=>delete f.record.tenant],['cross tenant identity',f=>f.record.tenant='other'],
  ['registry unavailable',f=>f.registryError=true],['grant unavailable',f=>f.grantError=true],
  ['missing grant',f=>f.grant=null],['revoked grant',f=>f.grant.status='revoked']
]) test(name,async()=>{const f=fixture();change(f);assert.equal(await run(f),false);});
test('revocation visible on next request',async()=>{const f=fixture();assert.equal(await run(f),true);f.grant.status='revoked';assert.equal(await run(f),false);});
test('route writes are denied',async()=>assert.equal(await fixture().authorize({headers:{}},{...route,scope:'relay:receipt:write'}),false));
test('Firestore read uses deterministic scoped key',async()=>{
  let read=0;
  const reader=createFirestoreServiceGrantReader({db:{collection(name){assert.equal(name,'neopassServiceGrants');return {doc(id){assert.equal(id,serviceGrantKey({subject,...route}));return {async get(){read++;return {exists:true,data:()=>initialGrant};}};}};}}});
  assert.deepEqual(await reader({subject,...route}),initialGrant);assert.equal(read,1);
  assert.notEqual(serviceGrantKey({subject,...route}),serviceGrantKey({subject,...route,tenant:'other'}));
});
test('missing Firestore document returns null',async()=>{
  const reader=createFirestoreServiceGrantReader({db:{collection:()=>({doc:()=>({get:async()=>({exists:false})})})}});
  assert.equal(await reader({subject,...route}),null);
});
test('missing configuration throws',()=>assert.throws(()=>createServiceAuthorizer()));
