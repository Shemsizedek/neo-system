// G054-C: disposable synthetic lab only. Never connects to an existing cluster.
// Usage: node g054_disposable_runtime.cjs --disposable PG_BIN CAREERS_DIR PG_MODULE
'use strict'
const fs = require('node:fs')
const path = require('node:path')
const os = require('node:os')
const crypto = require('node:crypto')
const assert = require('node:assert/strict')
const {execFileSync} = require('node:child_process')
const {setTimeout: sleep} = require('node:timers/promises')
const [flag, bin, careers, modulePath] = process.argv.slice(2)
if (flag !== '--disposable' || ![bin, careers, modulePath].every(x => x && path.isAbsolute(x))) {
  throw Error('explicit throwaway opt-in and absolute paths required')
}
// Pin all privileged fixture inputs to the reviewed G053 base, normalized LF.
const expected = {
  "migrations/001_initial.sql": "f28b9d9dc3790bc0368d74da4099610bb646749583595e0763e5206e7d70e0c5",
  "migrations/002_g049_workforce_review.sql": "78114ed68f4bec9533c46080f32a7d7bf1659db114c476ea568afd5bd358b080",
  "migrations/003_g053_sapien_persistence.sql": "dfbbd4aa36b2843a7652672c25d07fc2b982879d07623011f92e4e8c5c318aab",
  "tests/g053_disposable_acceptance.sql": "cee5faac7b862e9f6246ccbdfc9883304c9092be6383fc319290733648c4dbf5",
  "sapien-persistent-discovery.mjs": "440aae12f289660d3bdca8b3ada8f769477081a08a39570a3fbc5ea9a8927f14",
  "mcp-discovery-handler.mjs": "ab28e429eb70c46453a728d45fba2112de9e875764b461a22b650c7f29672255",
  "sapien-workforce-preview.mjs": "2c888884483052363c300965017f887e042f05c2907df0d4245b41d51442db37",
  "contracts.mjs": "af7147336784b6ad42ab4fe8decc0538d531e29c73ebf4cf94f31e50ed7b8dc1"
}
function source(key) {
  const sql = fs.readFileSync(path.join(careers,key),'utf8').replace(/\r\n/g,'\n')
  assert.equal(crypto.createHash('sha256').update(sql).digest('hex'),expected[key],key+' differs from G053')
  return sql
}
const suite = source('tests/g053_disposable_acceptance.sql')
  .replace(/^\\set ON_ERROR_STOP on$/m,'')
  .replace(/^\\ir \.\.\/(migrations\/[a-z0-9_]+\.sql)$/gm,(_,p)=>'\n'+source(p)+'\n')
assert(!/^\\/m.test(suite))
const { Client } = require(modulePath)
const port = 55479
const admin = 'fixture_admin'
const db = 'neo_g053_test'
const tmp = fs.mkdtempSync(path.join(os.tmpdir(),'neo-g054-'))
const data = path.join(tmp,'data')
const log = path.join(tmp,'postgres.log')
const bootstrap = path.join(tmp,'init-fixture')
const password = crypto.randomBytes(32).toString('hex')
let needStop = false
const connections = new Set()
function run(exe, args) {
  // Never read or use a caller's database URL or any production connection.
  return execFileSync(path.join(bin,exe+(process.platform==='win32'?'.exe':'')),args,
    {stdio:'ignore',timeout:45000,windowsHide:true,encoding:'utf8'})
}
function start() {
  needStop = true
  run('pg_ctl',['-D',data,'-w','-t','25','-l',log,'-o',
    '-c listen_addresses=127.0.0.1 -c unix_socket_directories= -p '+port,'start'])
}
async function closeAll() {
  for (const c of connections) { await c.end(); connections.delete(c) }
}
async function stop() {
  await closeAll()
  if (needStop) {
    run('pg_ctl',['-D',data,'-m','fast','-w','-t','20','stop'])
    needStop=false
  }
}
async function client(database=db) {
  const c=new Client({host:'127.0.0.1',port,database,user:admin,password,ssl:false,
    connectionTimeoutMillis:4000,statement_timeout:14000,query_timeout:16000,
    application_name:'neo-disposable-g054'})
  connections.add(c)
  await c.connect()
  const {rows:[r]}=await c.query("SELECT current_setting('data_directory') AS dir, current_setting('listen_addresses') AS bind, current_database() AS db, current_setting('server_version') AS version, inet_server_addr() AS ip")
  assert.equal(path.normalize(r.dir),path.normalize(data))
  assert.equal(r.bind,'127.0.0.1')
  assert.equal(r.ip,'127.0.0.1')
  assert.equal(r.db,database)
  assert(parseInt(r.version,10)>=15)
  return c
}
const asRole=(c,role)=>c.query('SET SESSION AUTHORIZATION g053_fixture_'+role)
const q=async (c,sql,args)=>(await c.query(sql,args)).rows
const review=(c,id)=>c.query("SELECT neo_careers.sapien_review_order($1,$2)",[id,'proof-'+id])
async function verifyRace(adminConn,key,winner) {
  const [row]=await q(adminConn,
    "SELECT reserved_cents::int AS reserved,ceiling_cents::int AS ceiling FROM neo_careers.sapien_budgets WHERE tenant_id='houston' AND budget_id=$1",[key])
  assert.deepEqual(row,{reserved:6000,ceiling:10000})
  const orders=await q(adminConn,
    "SELECT order_id,state FROM neo_careers.sapien_orders WHERE tenant_id='houston' AND budget_id=$1 ORDER BY order_id",[key])
  assert.deepEqual(orders,['a','b'].map(letter=>({order_id:key+letter,state:letter===winner?'review-ready':'draft'})))
  const [event]=await q(adminConn,"SELECT count(*)::int AS n FROM neo_careers.sapien_audit_events WHERE tenant_id='houston' AND entity_id IN ($1,$2) AND action='order-reviewed'",[key+'a',key+'b'])
  assert.equal(event.n,1)
}
async function race(adminConn,key,rollback) {
  const c1=await client(),c2=await client()
  await asRole(c1,'budget')
  await c1.query("SELECT neo_careers.sapien_register_budget($1,$2,10000,$3,clock_timestamp()+interval '1 day')",[key,key,key+'e'])
  await c1.query('RESET SESSION AUTHORIZATION')
  await asRole(c1,'author')
  for(const suffix of ['a','b']){
    await c1.query("SELECT neo_careers.sapien_create_order($1,$2,$2,$1,'neo-houses','example-employer','Synthetic task','Review only','Houston, TX','human','local','contract',6000,clock_timestamp()+interval '1 hour')",[key+suffix,key])
  }
  await c1.query('RESET SESSION AUTHORIZATION')
  await asRole(c1,'review')
  await asRole(c2,'review')
  await c1.query('BEGIN')
  await review(c1,key+'a')
  const pending=review(c2,key+'b').then(()=>({ok:true}),e=>({ok:false,code:e.code,message:e.message}))
  let blocked=false
  try {
    for (let i=0;i<120;i++) {
      const [row]=await q(adminConn,'SELECT $1::integer=ANY(pg_catalog.pg_blocking_pids($2::integer)) AS blocked',[c1.processID,c2.processID])
      if(row.blocked){ blocked=true; break }
      await sleep(25)
    }
    assert.equal(blocked,true,'second session never blocked on the first')
    await c1.query(rollback?'ROLLBACK':'COMMIT')
  } finally {
    if(!blocked) await c1.query('ROLLBACK')
  }
  const result=await pending
  if (rollback) assert.equal(result.ok,true)
  else {
    assert.equal(result.ok,false)
    assert.equal(result.code,'P0001')
    assert.match(result.message,/^budget exhausted,/)
  }
  await verifyRace(adminConn,key,rollback?'b':'a')
  console.log('PASS overlap observed:',rollback?'rollback lets waiter reserve':'commit rejects excess reservation','6000/10000, one review event')
  for (const c of [c1,c2]) { await c.end(); connections.delete(c) }
}
// The token verifier and role bindings below are disposable fixtures only.
// Exercise the actual RPC -> parameterized SQL -> forced-RLS path, not live NEOPass.
async function discovery(control) {
  const {pathToFileURL}=require('node:url')
  const dir=path.join(tmp,'modules')
  fs.mkdirSync(dir)
  for(const p of Object.keys(expected).filter(x=>x.endsWith('.mjs'))) {
    fs.writeFileSync(path.join(dir,p),source(p),{flag:'wx'})
  }
  const {createPersistentSapienDiscovery}=await import(pathToFileURL(path.join(dir,'sapien-persistent-discovery.mjs')).href)
  await control.query("CREATE ROLE g054_fixture_read NOLOGIN NOSUPERUSER NOBYPASSRLS; GRANT USAGE ON SCHEMA neo_careers TO g054_fixture_read; GRANT EXECUTE ON FUNCTION neo_careers.sapien_discover(text,text,text,text,text,text,integer,text) TO g054_fixture_read; INSERT INTO neo_careers.sapien_auth_binding(login_role,tenant_id,subject_id,scopes,active) VALUES ('g054_fixture_read','houston','reader054',ARRAY['sapien:order-read'],true)")
  const principal={tenantId:'houston',subject:'reader054',audience:'neo-careers-mcp',synthetic:true,scopes:['careers:discover'],expiresAt:2000}
  let opened=0,released=0
  const handler=createPersistentSapienDiscovery({
    now:()=>1000,
    verifyAccessToken:async v=>v==='test-reader'?principal:v==='wrong-binding'?{...principal,tenantId:'austin'}:null,
    openBoundConnection:async ()=>{
      // Deliberately use the same test role for the mismatched-tenant case.
      const c=await client()
      await c.query('SET SESSION AUTHORIZATION g054_fixture_read')
      assert.equal((await q(c,'SELECT session_user AS subject'))[0].subject,'g054_fixture_read')
      opened++
      return {query:(sql,params)=>c.query(sql,params),release:async()=>{await c.end();connections.delete(c);released++}}
    }
  })
  const rpc=(id,fixture='test-reader')=>handler({authorization:'Bearer '+fixture,body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name:'get_opportunity',arguments:{id}}}})
  const result=r=>JSON.parse(r.body.result.content[0].text)
  assert.equal((await rpc('g054commita','invalid')).status,401)
  assert.equal(opened,0)
  const order=result(await rpc('g054commita'))
  assert.equal(order.id,'g054commita')
  assert.equal(order.example,true)
  for (const field of ['publishable','workAuthorized','spendingAuthorized']) assert.equal(order[field],false)
  assert.equal((await rpc('g054commita','wrong-binding')).body.error.code,-32602)
  const reviewConn=await client()
  await asRole(reviewConn,'review')
  await reviewConn.query("SELECT neo_careers.sapien_cancel_order('g054commita')")
  assert.equal(result(await rpc('g054commita')),null)
  assert.equal(result(await rpc('g054rollbackb')).id,'g054rollbackb')
  await control.query("UPDATE neo_careers.sapien_auth_binding SET active=false WHERE login_role='g054_fixture_read'")
  assert.equal((await rpc('g054rollbackb')).body.error.code,-32602)
  assert.equal(opened,5)
  assert.equal(released,opened)
  console.log('PASS real SQL discovery: tenant mismatch denied, cancellation hidden, revoked binding denied, 5/5 readers released')
}

async function main(){
  try {
    fs.writeFileSync(bootstrap,password+'\n',{mode:0o600,flag:'wx'})
    try {
      run('initdb',['-D',data,'-U',admin,'-A','scram-sha-256','--pwfile='+bootstrap,'--no-locale','-E','UTF8'])
    } finally { fs.unlinkSync(bootstrap) }
    start()
    const bootstrapClient=await client('postgres')
    console.log('PostgreSQL', (await q(bootstrapClient,'SHOW server_version'))[0].server_version,'loopback only; fixture inputs matched')
    await bootstrapClient.query('CREATE DATABASE neo_g053_test')
    const control=await client()
    // Execute pinned SQL as a single simple-query message, preserving BEGIN/COMMIT and session changes.
    const results=await control.query(suite)
    assert.equal(results.at(-1).rows[0].result,'G053 disposable acceptance passed')
    console.log('PASS G053 disposable acceptance (expanded SQL)')
    await race(control,'g054commit',false)
    await race(control,'g054rollback',true)
    await stop()
    start()
    const fresh=await client()
    await verifyRace(fresh,'g054commit','a')
    await verifyRace(fresh,'g054rollback','b')
    assert.equal((await q(fresh,"SELECT count(*)::int AS n FROM neo_careers.sapien_dispatch_review WHERE dispatch_authorized"))[0].n,0)
    assert.equal((await q(fresh,"SELECT count(*)::int AS n FROM neo_careers.sapien_completion_proposals WHERE payment_authorized"))[0].n,0)
    console.log('PASS restart persistence; no dispatch/payment authorization')
    await discovery(fresh)
  } finally {
    await stop()
    if (!needStop && !fs.existsSync(path.join(data,'postmaster.pid'))) {
      fs.rmSync(tmp,{recursive:true,force:true,maxRetries:4,retryDelay:300})
      console.log('PASS stopped and removed only disposable instance')
    }
  }
}
main().catch(err=>{
  console.error('FAIL',err.code||err.name,err.message.slice(0,250),err.position||'')
  process.exitCode=1
})
