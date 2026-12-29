import test from 'node:test'
import assert from 'node:assert/strict'
import {createPersistentSapienDiscovery} from './sapien-persistent-discovery.mjs'

function harness() {
  let time=1000, rows=[{id:'job1',title:'Synthetic node work',description:'Fixture',kind:'contract',actor:'human',
    mode:'remote',location:'Houston, TX',source:'sapien-synthetic',example:true,publishable:false,
    workAuthorized:false,spendingAuthorized:false,privateEvidence:'not exported'}], opened=0,released=0
  const queries=[]
  const claims={subject:'reader1',tenantId:'houston',synthetic:true,audience:'neo-careers-mcp',expiresAt:2000,scopes:['careers:discover']}
  let mismatch=false
  const handler=createPersistentSapienDiscovery({
    now:()=>time,
    verifyAccessToken:async token=>token==='ok'?claims:token==='missing-tenant'?{...claims,tenantId:undefined}:token==='live'?{...claims,synthetic:false}:null,
    openBoundConnection:async binding=>{
      opened++
      assert.deepEqual(binding,{tenantId:'houston',subjectId:'reader1'})
      return {query:async (sql,args)=>{
        queries.push({sql,args})
        if(mismatch)throw new Error('private SQL identity mismatch')
        return {rows:rows.filter(r=>args[7]===null||r.id===args[7])}
      },release:async()=>{released++}}
    }
  })
  const rpc=(name,args={},token='ok')=>handler({authorization:'Bearer '+token,body:{jsonrpc:'2.0',id:1,method:'tools/call',params:{name,arguments:args}}})
  const result=r=>JSON.parse(r.body.result.content[0].text)
  return {rpc,result,queries,setRows:r=>{rows=r},setTime:t=>{time=t},mismatch:()=>{mismatch=true},counts:()=>({opened,released})}
}
test('authenticated query uses bound parameters and only safe fields',async()=>{
  const h=harness()
  const injection="' OR 1=1 --"
  const r=h.result(await h.rpc('search_opportunities',{query:injection,location:'Houston, TX',limit:1}))
  assert.equal(r.length,1);assert.equal(r[0].id,'job1')
  assert.equal(r[0].publishable,false);assert.equal('privateEvidence' in r[0],false)
  assert.equal(h.queries[0].sql,'SELECT * FROM neo_careers.sapien_discover($1,$2,$3,$4,$5,$6,$7,$8)')
  assert.deepEqual(h.queries[0].args,['houston','reader1',injection,null,null,'Houston, TX',1,null])
  assert.deepEqual(h.counts(),{opened:1,released:1})
})
test('get and search use a fresh SQL projection with no cached listing',async()=>{
  const h=harness()
  assert.equal(h.result(await h.rpc('get_opportunity',{id:'job1'})).id,'job1')
  h.setRows([])
  assert.equal(h.result(await h.rpc('get_opportunity',{id:'job1'})),null)
  assert.deepEqual(h.result(await h.rpc('search_opportunities')),[])
  assert.deepEqual(h.counts(),{opened:3,released:3})
})
test('cross-tenant and invalid tools fail closed before accessing database',async()=>{
  const h=harness()
  assert.equal((await h.rpc('search_opportunities',{},'bad')).status,401)
  assert.equal((await h.rpc('search_opportunities',{},'missing-tenant')).body.error.code,-32602)
  assert.equal((await h.rpc('search_opportunities',{},'live')).body.error.code,-32602)
  assert.equal((await h.rpc('search_opportunities',{tenantId:'austin'})).body.error.code,-32602)
  assert.equal((await h.rpc('search_opportunities',{limit:51})).body.error.code,-32602)
  assert.equal((await h.rpc('submit_application')).body.error.code,-32602)
  h.setTime(2000);assert.equal((await h.rpc('search_opportunities')).status,401)
  assert.deepEqual(h.counts(),{opened:0,released:0})
})
test('mismatched database connection releases and hides private database error',async()=>{
  const h=harness();h.mismatch()
  const r=await h.rpc('search_opportunities')
  assert.equal(r.body.error.code,-32602);assert.ok(!JSON.stringify(r).includes('private SQL'))
  assert.deepEqual(h.counts(),{opened:1,released:1})
})
test('invalid or authorizing projection does not leave connector',async()=>{
  const h=harness()
  h.setRows([{id:'job1',title:'Example',description:'Example',kind:'contract',actor:'human',mode:'remote',
    location:'Houston, TX',source:'sapien-synthetic',example:true,publishable:true,workAuthorized:false,spendingAuthorized:false}])
  assert.equal((await h.rpc('search_opportunities')).body.error.code,-32602)
  assert.deepEqual(h.counts(),{opened:1,released:1})
})
