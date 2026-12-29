import test from 'node:test'
import assert from 'node:assert/strict'
import {normalizeUSAJobsFixture,visibleFixtures} from './employment-source-fixtures.mjs'
import {createDiscoveryHandler} from './mcp-discovery-handler.mjs'
import {createWorkforcePreview} from './sapien-workforce-preview.mjs'
const now=Date.parse('2026-12-10T12:00:00Z')
const fixture={MatchedObjectId:'123',MatchedObjectDescriptor:{PositionTitle:'Example',OrganizationName:'Example agency',PositionURI:'https://www.usajobs.gov/job/123',PositionLocation:[{LocationName:'Houston, TX'}],PublicationStartDate:'2026-12-09T00:00:00Z',ApplicationCloseDate:'2026-12-12T00:00:00Z'}}
test('source fixture is nonpublishable and expires',()=>{
 const r=normalizeUSAJobsFixture(fixture,{retrievedAt:new Date(now).toISOString(),now})
 assert.equal(r.publishable,false);assert.equal(visibleFixtures([r],now+86400000).length,0)
 assert.throws(()=>normalizeUSAJobsFixture(fixture,{retrievedAt:'2026-12-08T00:00:00Z',now}))
 assert.throws(()=>normalizeUSAJobsFixture({...fixture,MatchedObjectDescriptor:{...fixture.MatchedObjectDescriptor,PositionURI:'https://example.org/job/123'}},{retrievedAt:new Date(now).toISOString(),now}))
})
test('discovery rejects missing or inadequate authorization and mutation',async()=>{
 const registry=createWorkforcePreview()
 const handle=createDiscoveryHandler({registry,now:()=>now,verifyAccessToken:async t=>t==='good'?{subject:'synthetic',audience:'neo-careers-mcp',expiresAt:now+1000,scopes:['careers:discover']}:null})
 const body={jsonrpc:'2.0',id:1,method:'tools/list'}
 assert.equal((await handle({body})).status,401)
 assert.equal((await handle({authorization:'Bearer bad',body})).status,401)
 assert.equal((await handle({authorization:'Bearer good',body})).body.result.tools.length,2)
 assert.equal((await handle({authorization:'Bearer good',body:{...body,method:'tools/call',params:{name:'submit_application'}}})).body.error.code,-32602)
})
