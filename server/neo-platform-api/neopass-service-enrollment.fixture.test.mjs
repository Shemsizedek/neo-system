import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync,rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomBytes } from 'node:crypto';
import { openFixtureEnrollment } from './neopass-service-enrollment.fixture.mjs';
import { createServiceAuthorizer } from './neopass-service-authorizer.mjs';
import { createNeopassSubjectResolver } from './integration-hub.mjs';
import { issueNeopassToken } from './neopass-google-auth.mjs';

test('fixture-only consent and revocation control plane',async t=>{
  let time=Date.now(),store;
  const dir=mkdtempSync(join(tmpdir(),'neo-enrollment-fixture-'));
  const filename=join(dir,'fixture-enrollment.sqlite');
  const owner='fixture:owner',temple='fixture:temple',market='fixture:market';
  const route={tenant:'synthetic-temple',service:'neo-sapien',scope:'sapien:assignment:read'};
  const marketRoute={service:'neo-relay',scope:'relay:receipt:read'};
  const options={...route,durationMs:60000};
  const secret=randomBytes(32),issuer='fixture-enrollment';
  const resolver=createNeopassSubjectResolver({secret,issuer});
  const session=id=>({headers:{authorization:'Bearer '+issueNeopassToken({subject:id,secret,issuer,ttlSeconds:3600})}});
  const trusted=req=>resolver({headers:req.headers});
  const actor=id=>trusted(session(id));
  let request;
  const open=()=>openFixtureEnrollment({filename,now:()=>time});
  const allowed=(id,r=route)=>createServiceAuthorizer({resolveSubject:resolver,registry:store.registry,readGrant:store.readGrant,now:()=>time})(session(id),r);
  try {
    store=open();
    await t.test('five principals exist without implicit service grants',async()=>{assert.equal(store.list(actor(owner)).length,0);assert.equal(await allowed(temple),false);});
    await t.test('only registered restricted fixture identity can request',()=>{assert.throws(()=>store.request('real-user',options));assert.throws(()=>store.request(owner,options));});
    await t.test('scope escalation and overlong consent rejected',()=>{assert.throws(()=>store.request(temple,{...options,scope:'sapien:assignment:write'}));assert.throws(()=>store.request(temple,{...options,durationMs:3600001}));});
    await t.test('request is pending and grants no access',async()=>{request=store.request(actor(temple),options);assert.equal(await allowed(temple),false);});
    await t.test('duplicate pending request rejected',()=>assert.throws(()=>store.request(actor(temple),options)));
    await t.test('worker cannot approve own enrollment',()=>assert.throws(()=>store.approve(actor(temple),request)));
    await t.test('owner approval creates exact scoped grant',async()=>{const g=store.approve(actor(owner),request);assert.equal(g.subject,temple);assert.equal(g.scope,route.scope);assert.equal(await allowed(temple),true);});
    await t.test('approved request cannot be replayed',()=>assert.throws(()=>store.approve(actor(owner),request)));
    await t.test('active consent cannot be silently extended',()=>assert.throws(()=>store.request(actor(temple),options)));
    await t.test('owner and worker see only permitted grant records',()=>{assert.equal(store.list(owner).length,1);assert.equal(store.list(temple).length,1);assert.equal(store.list(market).length,0);assert.throws(()=>store.events(market));});
    await t.test('persistent grant and audit survive reopen',async()=>{store.close();store=open();assert.equal(await allowed(temple),true);assert.deepEqual(store.events(owner).map(x=>x.event),['requested','approved']);});
    await t.test('different worker cannot revoke Temple grant',()=>assert.throws(()=>store.revoke(market,{subject:temple,...route})));
    await t.test('owner revokes and existing signed session loses access',async()=>{assert.equal(store.revoke(actor(owner),{subject:temple,...route}),true);assert.equal(await allowed(temple),false);});
    await t.test('repeat revocation has no duplicate effect',()=>assert.equal(store.revoke(owner,{subject:temple,...route}),false));
    await t.test('new consent must be explicitly requested and approved',async()=>{const id=store.request(actor(temple),options);assert.equal(await allowed(temple),false);store.approve(owner,id);assert.equal(await allowed(temple),true);});
    await t.test('grant expires automatically',async()=>{time+=60001;assert.equal(await allowed(temple),false);});
    await t.test('owner cannot approve expired pending request',()=>{const id=store.request(market,{...marketRoute,durationMs:60000});time+=300001;assert.throws(()=>store.approve(owner,id));});
    await t.test('cancel pending request blocks later approval',()=>{const id=store.request(market,{...marketRoute,durationMs:60000});assert.equal(store.revoke(owner,{subject:market,...marketRoute}),true);assert.throws(()=>store.approve(owner,id));});
    await t.test('worker self-disconnect immediately revokes its scope',async()=>{const id=store.request(market,{...marketRoute,durationMs:60000});store.approve(owner,id);assert.equal(await allowed(market,{tenant:route.tenant,...marketRoute}),true);store.revoke(market,{subject:market,...marketRoute});assert.equal(await allowed(market,{tenant:route.tenant,...marketRoute}),false);});
    await t.test('all five fixture subjects can request assigned scope, with no automatic approval',()=>{
      for(const name of ['advocate','social','health']){const r=name==='health'?{service:'neo-server',scope:'server:health:read'}:marketRoute;assert.ok(store.request('fixture:'+name,{...r,durationMs:60000}));}
      assert.equal(store.list(owner).filter(x=>x.status==='active'&&x.expiresMs>time).length,0);
    });
  }finally{if(store)store.close();rmSync(dir,{recursive:true,force:true});}
});
