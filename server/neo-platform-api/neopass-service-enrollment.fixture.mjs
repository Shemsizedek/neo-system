import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { servicePolicies } from './neopass-service-registry.mjs';
import { serviceGrantKey } from './neopass-service-authorizer.mjs';

// Test-only administrative control-plane prototype. No HTTP routes, real
// accounts, service credentials, production persistence or enrollment API.
const tenant='synthetic-temple';
const owner='fixture:owner';
const bindings=Object.freeze({
  'fixture:temple':['neo-sapien','sapien:assignment:read'],
  'fixture:advocate':['neo-relay','relay:receipt:read'],
  'fixture:social':['neo-relay','relay:receipt:read'],
  'fixture:market':['neo-relay','relay:receipt:read'],
  'fixture:health':['neo-server','server:health:read']
});
const deny=()=>{throw Error('fixture_enrollment_denied');};
export function openFixtureEnrollment({filename,now=Date.now}={}) {
  if(typeof filename!=='string'||!filename.endsWith('/fixture-enrollment.sqlite')||typeof now!=='function')deny();
  const db=new DatabaseSync(filename);
  db.exec(`CREATE TABLE IF NOT EXISTS fixture_identities(subject TEXT PRIMARY KEY, tenant TEXT NOT NULL, status TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS fixture_requests(id TEXT PRIMARY KEY, grant_key TEXT NOT NULL, subject TEXT NOT NULL, service TEXT NOT NULL, scope TEXT NOT NULL, duration INTEGER NOT NULL, deadline INTEGER NOT NULL, status TEXT NOT NULL);
  CREATE UNIQUE INDEX IF NOT EXISTS fixture_pending_once ON fixture_requests(grant_key) WHERE status='pending';
  CREATE TABLE IF NOT EXISTS fixture_grants(id TEXT PRIMARY KEY, record TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS fixture_events(seq INTEGER PRIMARY KEY, event TEXT NOT NULL, actor TEXT NOT NULL, grant_key TEXT NOT NULL, time INTEGER NOT NULL);`);
  const insert=db.prepare('INSERT OR IGNORE INTO fixture_identities VALUES(?,?,?)');
  for(const name of [owner,...Object.keys(bindings)])insert.run(name,tenant,'active');
  const identity=subject=>db.prepare('SELECT * FROM fixture_identities WHERE subject=?').get(subject);
  const grant=id=>{const row=db.prepare('SELECT record FROM fixture_grants WHERE id=?').get(id);return row?JSON.parse(row.record):null;};
  const ts=()=>{const value=now();if(!Number.isSafeInteger(value)||value<0)deny();return value;};
  const checkActor=actor=>{if(identity(actor)?.status!=='active')deny();};
  const keyOf=(subject,service,scope)=>{const rule=bindings[subject];if(!Object.hasOwn(bindings,subject)||rule[0]!==service||rule[1]!==scope||!Object.hasOwn(servicePolicies,service)||!servicePolicies[service].includes(scope))deny();return serviceGrantKey({subject,tenant,service,scope});};
  const event=(name,actor,key,time)=>db.prepare('INSERT INTO fixture_events(event,actor,grant_key,time) VALUES(?,?,?,?)').run(name,actor,key,time);
  const tx=fn=>{db.exec('BEGIN IMMEDIATE');try{const v=fn();db.exec('COMMIT');return v;}catch(e){db.exec('ROLLBACK');throw e;}};
  const put=(key,record)=>db.prepare('INSERT INTO fixture_grants VALUES(?,?) ON CONFLICT(id) DO UPDATE SET record=excluded.record').run(key,JSON.stringify(record));
  // actor must come from the trusted test resolver, never from request JSON.
  return {
    request(actor,{service,scope,durationMs}={}) {return tx(()=>{
      checkActor(actor);
      const key=keyOf(actor,service,scope),time=ts();
      if(!Number.isSafeInteger(durationMs)||durationMs<1000||durationMs>3600000)deny();
      const existing=grant(key);
      if(existing?.status==='active'&&existing.expiresMs>time)deny();
      db.prepare("UPDATE fixture_requests SET status='expired' WHERE grant_key=? AND status='pending' AND deadline<=?").run(key,time);
      const id=randomUUID();
      db.prepare("INSERT INTO fixture_requests VALUES(?,?,?,?,?,?,?,'pending')").run(id,key,actor,service,scope,durationMs,time+300000);
      event('requested',actor,key,time);return id;
    });},
    approve(actor,id) {return tx(()=>{
      checkActor(actor);if(actor!==owner)deny();
      const row=db.prepare('SELECT * FROM fixture_requests WHERE id=?').get(id),time=ts();
      if(!row||row.status!=='pending'||row.deadline<=time)deny();
      checkActor(row.subject);
      const key=keyOf(row.subject,row.service,row.scope);
      if(key!==row.grant_key)deny();
      const current=grant(key);if(current?.status==='active'&&current.expiresMs>time)deny();
      const record={subject:row.subject,tenant,service:row.service,scope:row.scope,status:'active',notBeforeMs:time,expiresMs:time+row.duration};
      put(key,record);db.prepare("UPDATE fixture_requests SET status='approved' WHERE id=?").run(id);
      event('approved',actor,key,time);return record;
    });},
    revoke(actor,{subject,service,scope}={}) {return tx(()=>{
      checkActor(actor);if(actor!==owner&&actor!==subject)deny();
      const key=keyOf(subject,service,scope),time=ts(),current=grant(key);
      const pending=db.prepare("UPDATE fixture_requests SET status='cancelled' WHERE grant_key=? AND status='pending'").run(key).changes;
      if(current?.status==='active'){put(key,{...current,status:'revoked'});event('revoked',actor,key,time);}
      else if(pending)event('cancelled',actor,key,time);
      return Boolean(pending||current?.status==='active');
    });},
    // Only fixture owner gets the administrative view; each worker sees own grants.
    list(actor) {checkActor(actor);return db.prepare('SELECT record FROM fixture_grants').all().map(row=>JSON.parse(row.record)).filter(row=>actor===owner||row.subject===actor);},
    events(actor) {checkActor(actor);if(actor!==owner)deny();return db.prepare('SELECT event,actor,grant_key,time FROM fixture_events ORDER BY seq').all();},
    registry:{getNEOpassCredential:async id=>identity(id)},
    readGrant:async key=>grant(serviceGrantKey(key)),
    close:()=>db.close()
  };
}
