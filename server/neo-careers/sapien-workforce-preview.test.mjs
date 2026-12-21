import test from 'node:test'
import assert from 'node:assert/strict'
import {createWorkforcePreview,callDiscovery} from './sapien-workforce-preview.mjs'
const input={id:'job1',employerId:'org1',title:'Hosting support',description:'Synthetic node task',kind:'contract',compensation:{asset:'USD',units:'25',fiatReference:'Illustrative only'},source:'synthetic',sourceId:'example1',mode:'remote',actor:'human',location:'Houston, TX'}
test('reject unreviewed employers, live feeds and duplicate source records',async()=>{
 const r=createWorkforcePreview({reviewEmployerEvidence:async()=>true})
 assert.throws(()=>r.importExample(input),/employer review/)
 await assert.rejects(r.reviewEmployer({id:'org1',reviewerId:'org1',evidenceRef:'e1'}))
 await r.reviewEmployer({id:'org1',reviewerId:'reviewer1',evidenceRef:'e1'})
 assert.throws(()=>r.importExample({...input,source:'live'}))
 r.importExample(input)
 assert.throws(()=>r.importExample({...input,id:'job2'}),/duplicate/)
})
test('no verifier means no review',async()=>{
 await assert.rejects(createWorkforcePreview().reviewEmployer({id:'org1',reviewerId:'reviewer1',evidenceRef:'e1'}))
})
test('discovery is bounded and read-only; proposals do not authorize work',async()=>{
 const r=createWorkforcePreview({reviewEmployerEvidence:async()=>true})
 await r.reviewEmployer({id:'org1',reviewerId:'reviewer1',evidenceRef:'e1'})
 r.importExample(input)
 assert.equal(callDiscovery(r,'search_opportunities',{query:'hosting',location:'Houston, TX'}).length,1)
 assert.equal(callDiscovery(r,'search_opportunities',{actor:'ai-service'}).length,0)
 assert.throws(()=>callDiscovery(r,'search_opportunities',{limit:51}))
 assert.throws(()=>callDiscovery(r,'submit_application',{}))
 assert.throws(()=>r.propose({id:'p1',opportunityId:'job1',principalId:'user1',actor:'ai-service'}))
 const p=r.propose({id:'p1',opportunityId:'job1',principalId:'user1',actor:'human'})
 assert.equal(p.workAuthorized,false);assert.equal(p.spendingAuthorized,false)
 assert.throws(()=>r.propose({id:'p1',opportunityId:'job1',principalId:'user1',actor:'human'}))
})
