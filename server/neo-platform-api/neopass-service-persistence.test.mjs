import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createNeopassSubjectResolver } from './integration-hub.mjs';
import { issueNeopassToken } from './neopass-google-auth.mjs';
import { createServiceAuthorizer, serviceGrantKey } from './neopass-service-authorizer.mjs';

// Synthetic integration fixture only. No production credentials, listeners,
// identity enrollment endpoints, live grants, or database migrations.
test('persistent service registry and cryptographic session lifecycle', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'neo-svc-test-'));
  const path = join(dir, 'fixture.sqlite');
  let db;
  try {
    db = new DatabaseSync(path);
    db.exec("CREATE TABLE identities(subject TEXT PRIMARY KEY, tenant TEXT NOT NULL, status TEXT NOT NULL); CREATE TABLE grants(id TEXT PRIMARY KEY, record TEXT NOT NULL); CREATE TABLE assignments(id TEXT PRIMARY KEY, tenant TEXT NOT NULL, owner TEXT NOT NULL);");
    const tenant = 'synthetic-temple';
    const issuer = 'fixture-neopass';
    const secret = randomBytes(32);
    const now = Date.now();
    const routes = {
      temple: {tenant,service:'neo-sapien',scope:'sapien:assignment:read'},
      advocate: {tenant,service:'neo-relay',scope:'relay:receipt:read'},
      social: {tenant,service:'neo-relay',scope:'relay:receipt:read'},
      market: {tenant,service:'neo-relay',scope:'relay:receipt:read'},
      health: {tenant,service:'neo-server',scope:'server:health:read'}
    };
    const subject = name => 'fixture:'+name;
    const put = grant => db.prepare('INSERT INTO grants VALUES(?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(serviceGrantKey(grant),JSON.stringify(grant));
    const grants = {};
    for (const [name,route] of Object.entries(routes)) {
      const id = subject(name);
      db.prepare('INSERT INTO identities VALUES(?,?,?)').run(id,tenant,'active');
      const grant = {subject:id,...route,status:'active',notBeforeMs:now-1000,expiresMs:now+600000};
      put(grant); grants[name]=grant;
    }
    db.prepare('INSERT INTO assignments VALUES(?,?,?)').run('synthetic-task-001',tenant,subject('temple'));
    const resolver = createNeopassSubjectResolver({secret,issuer});
    const authorizer = () => createServiceAuthorizer({
      resolveSubject:resolver,
      registry:{getNEOpassCredential:async id=>db.prepare('SELECT * FROM identities WHERE subject=?').get(id)},
      readGrant:async key=>{const row=db.prepare('SELECT record FROM grants WHERE id=?').get(serviceGrantKey(key));return row?JSON.parse(row.record):null;}
    });
    let authorize=authorizer();
    const token = (name,opts={})=>issueNeopassToken({subject:subject(name),secret,issuer,ttlSeconds:600,...opts});
    const req = value=>({headers:{authorization:'Bearer '+value}});
    // Request-shaping is owned by this test fixture, not the caller.
    const assignment = async value => {
      const request=req(value);
      if (!await authorize(request,routes.temple)) return null;
      const checked={headers:request.headers};
      const owner=resolver(checked);
      return db.prepare('SELECT id FROM assignments WHERE tenant=? AND owner=?').get(tenant,owner)?.id || null;
    };
    await t.test('all five fixture identities have exactly their explicitly assigned read scope',async()=>{
      for (const [name,route] of Object.entries(routes)) assert.equal(await authorize(req(token(name)),route),true);
      assert.equal(db.prepare('SELECT count(*) AS n FROM grants').get().n,5);
    });
    await t.test('persisted grants survive database close and reopen',async()=>{
      db.close();db=new DatabaseSync(path);authorize=authorizer();
      assert.equal(await authorize(req(token('temple')),routes.temple),true);
      assert.equal(db.prepare('SELECT count(*) AS n FROM identities').get().n,5);
    });
    await t.test('valid signed Temple session reads one synthetic assignment',async()=>assert.equal(await assignment(token('temple')),'synthetic-task-001'));
    await t.test('Advocate cannot read Temple assignments',async()=>assert.equal(await assignment(token('advocate')),null));
    await t.test('tampered signature rejected',async()=>{
      const parts=token('temple').split('.');parts[2]=(parts[2][0]==='A'?'B':'A')+parts[2].slice(1);
      assert.equal(await assignment(parts.join('.')),null);
    });
    await t.test('wrong signing material rejected',async()=>assert.equal(await assignment(token('temple',{secret:randomBytes(32)})),null));
    await t.test('wrong issuer rejected',async()=>assert.equal(await assignment(token('temple',{issuer:'wrong-fixture'})),null));
    await t.test('expired signed session rejected',async()=>assert.equal(await assignment(token('temple',{ttlSeconds:-60})),null));
    await t.test('purpose-bound browser bearer rejected',async()=>assert.equal(await assignment(token('temple',{claims:{token_use:'browser'}})),null));
    await t.test('cross tenant rejected',async()=>assert.equal(await authorize(req(token('temple')),{...routes.temple,tenant:'other-fixture'}),false));
    await t.test('unlisted write permission rejected',async()=>assert.equal(await authorize(req(token('temple')),{...routes.temple,scope:'sapien:assignment:write'}),false));
    await t.test('same session loses access immediately after persisted revocation',async()=>{
      const session=token('temple');assert.equal(await assignment(session),'synthetic-task-001');
      put({...grants.temple,status:'revoked'});assert.equal(await assignment(session),null);
      db.close();db=new DatabaseSync(path);authorize=authorizer();
      assert.equal(await assignment(session),null);
    });
    await t.test('inactive identity rejected despite active grant',async()=>{
      db.prepare('UPDATE identities SET status=? WHERE subject=?').run('inactive',subject('health'));
      assert.equal(await authorize(req(token('health')),routes.health),false);
    });
    await t.test('missing durable grant rejected',async()=>{
      db.prepare('DELETE FROM grants WHERE id=?').run(serviceGrantKey(grants.market));
      assert.equal(await authorize(req(token('market')),routes.market),false);
    });
    await t.test('storage failure denies instead of falling back',async()=>{
      db.close();db=undefined;
      assert.equal(await authorize(req(token('social')),routes.social),false);
    });
  } finally { if(db)db.close();rmSync(dir,{recursive:true,force:true}); }
});
